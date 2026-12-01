<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Query;

use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\NodeEffectType;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\ApprovalFieldConfiguration;
use Shopwell\Core\Framework\ApprovalFlow\Publication\NodePlanCompiler;
use Shopwell\Core\Framework\Form\LineItemTotal;
use Shopwell\Core\Framework\Log\Package;

/**
 * Projects the frozen form using only rules from nodes assigned to this viewer.
 *
 * @phpstan-import-type NodePlan from NodePlanCompiler
 *
 * @phpstan-type FieldRules object{fields: list<object{field: string, access: string}>}&\stdClass
 * @phpstan-type AssignedNodes array{contractJson: string, nodePlanJson: string, nodeIds: list<string>, grantedNodes?: array<string, true>}
 *
 * @internal
 */
#[Package('framework')]
class ApprovalFormReader
{
    /**
     * @param array<string, AssignedNodes> $assignmentsByRelease
     */
    public function read(string $formJson, array $assignmentsByRelease): \stdClass
    {
        $rules = [];
        foreach ($assignmentsByRelease as $assignment) {
            foreach ($this->fieldRules($assignment) as $field => $allowed) {
                $rules[$field] = ($rules[$field] ?? true) && $allowed;
            }
        }
        $form = json_decode($formJson, flags: \JSON_THROW_ON_ERROR);
        \assert($form instanceof \stdClass);

        return $this->project($form, $rules, 'form', inheritedAccess: false);
    }

    public function labels(\stdClass $visibleForm, string $schemaJson): \stdClass
    {
        $schema = json_decode($schemaJson, true, flags: \JSON_THROW_ON_ERROR);
        $labels = new \stdClass();
        $this->collectLabels($visibleForm, $schema, 'form', $labels);

        return $labels;
    }

    /**
     * @return list<array{id: string, title: string, fields: list<string>}>
     */
    public function sections(\stdClass $visibleForm, string $schemaJson): array
    {
        $schema = json_decode($schemaJson, true, flags: \JSON_THROW_ON_ERROR);
        $rows = $schema['x-shopwell-layout'] ?? [];
        $offset = 0;
        $sections = [];
        foreach ($schema['x-shopwell-sections'] ?? [] as $section) {
            $fields = [];
            foreach (\array_slice($rows, $offset, $section['rowCount']) as $row) {
                foreach ($row as $key) {
                    if (\property_exists($visibleForm, $key)) {
                        $fields[] = $key;
                    }
                }
            }
            $offset += $section['rowCount'];
            if ($fields !== []) {
                $sections[] = ['id' => $section['id'], 'title' => $section['title'], 'fields' => $fields];
            }
        }

        return $sections;
    }

    /**
     * @param AssignedNodes $assignment
     *
     * @return array<string, bool>
     */
    private function fieldRules(array $assignment): array
    {
        /** @var object{nodeTypes: list<object{type: string, version: string, allowedEffects: list<string>}>} $contract */
        $contract = json_decode($assignment['contractJson'], flags: \JSON_THROW_ON_ERROR);
        $approvalTypes = [];
        foreach ($contract->nodeTypes as $type) {
            if (\in_array(NodeEffectType::RequestApproval->value, $type->allowedEffects, true)) {
                $approvalTypes[$type->type . '@' . $type->version] = true;
            }
        }

        $assigned = array_fill_keys($assignment['nodeIds'], true);
        /** @var NodePlan $plan */
        $plan = json_decode($assignment['nodePlanJson'], flags: \JSON_THROW_ON_ERROR);
        $rules = [];
        foreach ($plan->nodes as $node) {
            $reviewer = isset($assigned[$node->nodeId], $approvalTypes[$node->type . '@' . $node->typeVersion]);
            if (!$reviewer && !isset($assignment['grantedNodes'][$node->nodeId])) {
                continue;
            }
            // Participant grants and task assignments use the field rules of their own frozen node.
            /** @var FieldRules $configuration */
            $configuration = $node->configuration;
            foreach ($configuration->fields as $field) {
                $visible = \in_array($field->access, [ApprovalFieldConfiguration::READ_ONLY, ApprovalFieldConfiguration::EDITABLE], true);
                $rules[$field->field] = ($rules[$field->field] ?? true) && $visible;
            }
        }

        return $rules;
    }

    /**
     * @param array<string, mixed> $schema
     */
    private function collectLabels(\stdClass $form, array $schema, string $prefix, \stdClass $labels): void
    {
        foreach (get_object_vars($form) as $name => $value) {
            $key = (string) $name;
            $path = $prefix . '.' . $key;
            $property = $schema['properties'][$key] ?? [];
            $property = \is_array($property) ? $property : [];
            $labels->$path = [
                'title' => \is_string($property['title'] ?? null) ? $property['title'] : $key,
                'labelSnippet' => \is_string($property['x-shopwell-label-snippet'] ?? null) ? $property['x-shopwell-label-snippet'] : null,
            ];
            if (\is_string($property['x-shopwell-control'] ?? null)) {
                $labels->{$path}['control'] = $property['x-shopwell-control'];
            }
            if (isset($property['items']['x-shopwell-columns'])) {
                foreach ($property['items']['x-shopwell-columns'] as $column) {
                    $cell = $property['items']['properties'][$column] ?? [];
                    $description = [
                        'key' => $column,
                        'label' => $cell['title'] ?? $column,
                        'control' => $cell['x-shopwell-control'] ?? null,
                    ];
                    if (($cell['x-shopwell-show-total'] ?? false) && \is_array($value)) {
                        $sum = LineItemTotal::sum(array_column($value, $column));
                        $description['total'] = $sum === null ? null : (string) $sum;
                    }
                    $labels->{$path}['columns'][] = $description;
                }
            }
            $selection = $this->selectedLabels($property, $value);
            if ($selection !== []) {
                $labels->{$path}['selectedLabels'] = $selection;
            }
            if ($value instanceof \stdClass) {
                $this->collectLabels($value, $property, $path, $labels);
            }
        }
    }

    /**
     * Resolve titled JSON Schema choices against the submitted selection only.
     *
     * @param array<string, mixed> $property
     *
     * @return list<string>
     */
    private function selectedLabels(array $property, mixed $value): array
    {
        $choices = \is_array($value) ? ($property['items']['oneOf'] ?? null) : ($property['oneOf'] ?? null);
        if (!\is_array($choices)) {
            return [];
        }

        $titles = [];
        foreach ($choices as $choice) {
            if (\is_string($choice['const'] ?? null) && \is_string($choice['title'] ?? null)) {
                $titles[$choice['const']] = $choice['title'];
            }
        }

        $labels = [];
        foreach (\is_array($value) ? $value : [$value] as $selected) {
            if (!\is_string($selected) || !isset($titles[$selected])) {
                return [];
            }
            $labels[] = $titles[$selected];
        }

        return $labels;
    }

    /**
     * @param array<string, bool> $rules
     */
    private function project(\stdClass $form, array $rules, string $prefix, bool $inheritedAccess): \stdClass
    {
        $visible = new \stdClass();
        foreach (get_object_vars($form) as $name => $value) {
            // PHP converts numeric property names to integer keys when materializing this array.
            $key = (string) $name;
            // The current field reference syntax has no escape for a dot inside a property name.
            if (str_contains($key, '.')) {
                continue;
            }
            $path = $prefix . '.' . $key;
            if (($rules[$path] ?? null) === false) {
                continue;
            }
            $allowed = $rules[$path] ?? $inheritedAccess;
            if ($value instanceof \stdClass) {
                $children = $this->project($value, $rules, $path, $allowed);
                if ($allowed || get_object_vars($children) !== []) {
                    $visible->$key = $children;
                }
                continue;
            }
            if (!$allowed) {
                continue;
            }
            if (\is_array($value)) {
                foreach ($rules as $field => $access) {
                    // Lists are atomic until the form contract defines element-level projection.
                    if (str_starts_with($field, $path . '.')) {
                        continue 2;
                    }
                }
            }
            $visible->$key = $value;
        }

        return $visible;
    }
}
