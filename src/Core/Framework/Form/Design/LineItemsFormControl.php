<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form\Design;

use Shopwell\Core\Framework\Form\FormException;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final class LineItemsFormControl extends FormControl
{
    /**
     * @var array<string, FormControl>
     */
    private readonly array $columnControls;

    /**
     * @param iterable<FormControl> $columnControls
     */
    public function __construct(iterable $columnControls)
    {
        parent::__construct(
            'lineItems',
            'sw-form-design.controls.lineItems',
            'regular-table',
            ['type' => 'array'],
            'sw-form-design-line-items-preview',
            'sw-form-design-line-items-settings',
            illustration: '/administration/administration/static/img/experience-studio/element-icons/grid-container.svg',
        );
        $controls = [];
        foreach ($columnControls as $control) {
            $controls[$control->kind] = $control;
        }
        $this->columnControls = $controls;
    }

    public function getSettingsProps(): array
    {
        $types = [];
        foreach ($this->columnControls as $control) {
            $types[] = ['value' => $control->kind, 'snippet' => $control->labelSnippet, 'numeric' => $this->isNumeric($control)];
        }

        return ['columnTypes' => $types];
    }

    public function getConstraints(array $settings): array
    {
        $columns = $settings['columns'] ?? null;
        if (!\is_array($columns) || !array_is_list($columns) || $columns === []) {
            throw FormException::invalidDesign('A line items field needs at least one column.');
        }

        $properties = [];
        $required = [];
        $products = [];
        foreach ($columns as $column) {
            $key = $column['key'] ?? null;
            $kind = $column['kind'] ?? null;
            $label = $column['label'] ?? null;
            if (!\is_string($key) || !preg_match('/^[a-zA-Z][a-zA-Z0-9_]*$/D', $key) || isset($properties[$key])) {
                throw FormException::invalidDesign('Each line item column needs a unique field key.');
            }
            if (!\is_string($label) || trim($label) === '' || !\is_bool($column['required'] ?? null)) {
                throw FormException::invalidDesign('Each line item column needs a label and required setting.');
            }
            if (!\is_string($kind) || !isset($this->columnControls[$kind])) {
                throw FormException::invalidDesign('Unknown line item column control: ' . $key);
            }
            $control = $this->columnControls[$kind];
            $properties[$key] = [...$control->schema, ...$control->getConstraints([]), 'title' => $label, 'x-shopwell-control' => $kind];
            if (\array_key_exists('showTotal', $column)) {
                if (!\is_bool($column['showTotal']) || ($column['showTotal'] && !$this->isNumeric($control))) {
                    throw FormException::invalidDesign('Only numeric line item columns can show a total.');
                }
                if ($column['showTotal']) {
                    $properties[$key]['x-shopwell-show-total'] = true;
                }
            }
            if (\array_key_exists('productOf', $column)) {
                $products[$key] = $column['productOf'];
            }
            if ($column['required']) {
                $required[] = $key;
                if ($properties[$key]['type'] === 'string') {
                    $properties[$key]['minLength'] = max(1, $properties[$key]['minLength'] ?? 0);
                }
            }
        }

        foreach ($products as $target => $factors) {
            if (!\is_array($factors) || !array_is_list($factors) || \count($factors) !== 2
                || !\in_array($properties[$target]['type'], ['number', 'integer'], true)) {
                throw FormException::invalidDesign('A product column needs a numeric result and two factors: ' . $target);
            }
            foreach ($factors as $source) {
                if (!\is_string($source) || isset($products[$source]) || !\in_array($properties[$source]['type'] ?? null, ['number', 'integer'], true)) {
                    throw FormException::invalidDesign('A product factor must reference a numeric input column: ' . $target);
                }
            }
        }

        return [
            'minItems' => 1,
            'items' => [
                'type' => 'object',
                'additionalProperties' => false,
                'minProperties' => 1,
                'properties' => (object) $properties,
                'required' => $required,
                'x-shopwell-columns' => array_keys($properties),
                ...($products === [] ? [] : ['x-shopwell-products' => (object) $products]),
            ],
        ];
    }

    private function isNumeric(FormControl $control): bool
    {
        return \in_array($control->schema['type'] ?? null, ['number', 'integer'], true);
    }
}
