<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form;

use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final class FormAnswers
{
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
