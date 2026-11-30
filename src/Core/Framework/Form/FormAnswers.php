<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form;

use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Util\CanonicalJson;

/**
 * @internal
 */
#[Package('framework')]
final class FormAnswers
{
    public static function copy(string $answers, string $originalSchema, string $currentSchema): \stdClass
    {
        return self::prepare(self::compatibleValues($answers, $originalSchema, $currentSchema), $currentSchema);
    }

    public static function compatibleValues(string $answers, string $originalSchema, string $currentSchema): \stdClass
    {
        $original = self::properties(json_decode($originalSchema, flags: \JSON_THROW_ON_ERROR));
        $current = self::properties(json_decode($currentSchema, flags: \JSON_THROW_ON_ERROR));
        $values = new \stdClass();
        foreach (get_object_vars(json_decode($answers, flags: \JSON_THROW_ON_ERROR)) as $key => $value) {
            $previous = $original[$key] ?? null;
            $field = $current[$key] ?? null;
            // Field keys survive publication. A changed control or value contract needs a fresh answer.
            if ($field !== null && self::fieldContract($field) === self::fieldContract($previous)) {
                $values->$key = $value;
            }
        }

        return $values;
    }

    public static function prepare(\stdClass $answers, string $schema): \stdClass
    {
        $values = clone $answers;
        $document = json_decode($schema, true, flags: \JSON_THROW_ON_ERROR);
        foreach ($document['x-shopwell-visibility'] ?? [] as $rule) {
            if (($values->{$rule['source']} ?? null) !== $rule['equals']) {
                unset($values->{$rule['field']});
            }
        }

        foreach ($document['properties'] ?? [] as $field => $property) {
            $items = $property['items'] ?? [];
            $products = $items['x-shopwell-products'] ?? [];
            if ($products === [] || !\is_array($values->$field ?? null)) {
                continue;
            }
            foreach ($values->$field as $index => $row) {
                if (!$row instanceof \stdClass) {
                    continue;
                }
                $values->{$field}[$index] = self::calculateRow($row, $products, $items['properties']);
            }
        }

        return $values;
    }

    /**
     * @return array<string, mixed>
     */
    private static function properties(\stdClass $schema): array
    {
        return get_object_vars($schema->properties ?? new \stdClass());
    }

    private static function fieldContract(mixed $field): string
    {
        if ($field instanceof \stdClass) {
            $field = clone $field;
            unset($field->title, $field->description, $field->{'x-shopwell-placeholder'}, $field->{'x-shopwell-label-snippet'});
        }

        return CanonicalJson::encode($field);
    }

    /**
     * @param array<string, array{string, string}> $products
     * @param array<string, array<string, mixed>> $columns
     */
    private static function calculateRow(\stdClass $row, array $products, array $columns): \stdClass
    {
        $result = clone $row;
        foreach ($products as $target => [$left, $right]) {
            $value = LineItemProduct::calculate($row->$left ?? null, $row->$right ?? null, $columns[$target] + ['title' => $target]);
            if ($value === null) {
                unset($result->$target);
            } else {
                $result->$target = $value;
            }
        }

        return $result;
    }
}
