<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form\Design;

use Shopwell\Core\Framework\Form\FormException;
use Shopwell\Core\Framework\Form\PublishedForm;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
class FormDesignCompiler
{
    public function __construct(private readonly FormDesignCatalog $catalog)
    {
    }

    /**
     * @param array<string, mixed> $design
     */
    public function compile(string $releaseId, array $design): PublishedForm
    {
        $name = $design['name'] ?? null;
        $rows = $design['rows'] ?? null;
        if (!\is_string($name) || trim($name) === '' || mb_strlen($name) > 255 || !\is_array($rows) || !array_is_list($rows)) {
            throw FormException::invalidDesign('A form name and a list of rows are required.');
        }
        $sections = FormDesignSections::normalize($design['sections'] ?? [], \count($rows));
        $properties = [];
        $layout = [];
        $required = [];
        $visibility = [];
        $widths = [];
        $stacked = [];
        foreach ($rows as $row) {
            if (!\is_array($row) || !array_is_list($row) || $row === []) {
                throw FormException::invalidDesign('Each row must contain fields.');
            }
            $keys = [];
            foreach ($row as $field) {
                if (!\is_array($field) || !\is_string($field['key'] ?? null) || !preg_match('/^[a-zA-Z][a-zA-Z0-9_]*$/D', $field['key'])
                    || !\is_string($field['label'] ?? null) || trim($field['label']) === '' || !\is_string($field['kind'] ?? null) || !\is_bool($field['required'] ?? null)) {
                    throw FormException::invalidDesign('Each field requires a stable key, control, label and required setting.');
                }
                $key = $field['key'];
                if (isset($properties[$key])) {
                    throw FormException::invalidDesign('Duplicate field key: ' . $key);
                }
                $settings = $field['settings'] ?? [];
                if (!\is_array($settings) || ($settings !== [] && array_is_list($settings))) {
                    throw FormException::invalidDesign('Field settings must be an object: ' . $key);
                }
                $properties[$key] = $this->catalog->field($field['kind'], $field['label'], $settings);
                if (isset($field['placeholder'])) {
                    if (!\is_string($field['placeholder'])) {
                        throw FormException::invalidDesign('A field placeholder must be text.');
                    }
                    $properties[$key]->{'x-shopwell-placeholder'} = $field['placeholder'];
                }
                if (\array_key_exists('visibleWhen', $field)) {
                    $visibility[$key] = $field['visibleWhen'];
                }
                if (\array_key_exists('stacked', $field)) {
                    if (!\is_bool($field['stacked'])) {
                        throw FormException::invalidDesign('The stacked setting must be a boolean: ' . $key);
                    }
                    if ($field['stacked']) {
                        if ($keys === [] || \array_key_exists('width', $field)) {
                            throw FormException::invalidDesign('A stacked field needs a preceding column and inherits its width: ' . $key);
                        }
                        $stacked[] = $key;
                    }
                }
                if (\array_key_exists('width', $field)) {
                    $width = $field['width'];
                    if ((!\is_int($width) && !\is_float($width)) || !is_finite($width) || $width <= 0) {
                        throw FormException::invalidDesign('Field width must be a positive number: ' . $key);
                    }
                    $widths[$key] = $width;
                }
                $keys[] = $key;
                if ($field['required']) {
                    $required[] = $key;
                }
            }
            $layout[] = $keys;
        }
        foreach ($properties as $field) {
            $condition = $field->{'x-shopwell-condition'} ?? null;
            $currency = $condition instanceof \stdClass ? ($condition->currencyField ?? null) : null;
            if ($currency !== null && ($properties[$currency]->type ?? null) !== 'string') {
                throw FormException::invalidDesign('Missing currency field: ' . $currency);
            }
        }

        return new PublishedForm(json_encode([
            '$schema' => 'https://json-schema.org/draft/2020-12/schema',
            '$id' => $releaseId,
            'type' => 'object',
            'title' => $name,
            'additionalProperties' => false,
            'properties' => (object) $properties,
            'required' => array_values(array_diff($required, array_keys($visibility))),
            'x-shopwell-layout' => $layout,
            ...($sections === [] ? [] : ['x-shopwell-sections' => $sections]),
            ...($stacked === [] ? [] : ['x-shopwell-stacked-fields' => $stacked]),
            ...($widths === [] ? [] : ['x-shopwell-column-widths' => (object) $widths]),
            ...FormVisibilityCompiler::compile($visibility, $properties, $required),
        ], \JSON_THROW_ON_ERROR));
    }
}
