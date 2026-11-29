<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form\Design;

use Shopwell\Core\Framework\Form\FormException;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final class ChoiceFormControl extends FormControl
{
    public function __construct(string $kind, string $icon, private readonly bool $multiple, ?string $illustration = null)
    {
        parent::__construct(
            $kind,
            'sw-form-design.controls.' . $kind,
            $icon,
            ['type' => $multiple ? 'array' : 'string'],
            'sw-form-design-choice-preview',
            'sw-form-design-choice-settings',
            illustration: $illustration,
            groupSnippet: 'sw-form-design.groups.selection',
            visibilityOptionsSetting: $multiple ? null : 'options',
        );
    }

    public function getConstraints(array $settings): array
    {
        $options = $settings['options'] ?? null;
        if (!\is_array($options) || !array_is_list($options) || $options === []) {
            throw FormException::invalidDesign('A choice field needs at least one option.');
        }

        $choices = [];
        foreach ($options as $option) {
            $value = $option['value'] ?? null;
            $label = $option['label'] ?? null;
            if (!\is_string($value) || trim($value) === '' || !\is_string($label) || trim($label) === '') {
                throw FormException::invalidDesign('Each option needs a value and a label.');
            }
            if (isset($choices[$value])) {
                throw FormException::invalidDesign('Duplicate option value: ' . $value);
            }
            $choices[$value] = ['const' => $value, 'title' => $label];
        }

        $choice = ['oneOf' => array_values($choices)];
        if ($this->multiple) {
            return ['items' => ['type' => 'string', ...$choice], 'minItems' => 1, 'uniqueItems' => true];
        }

        return $choice;
    }
}
