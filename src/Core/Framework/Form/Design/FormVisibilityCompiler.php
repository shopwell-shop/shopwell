<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form\Design;

use Shopwell\Core\Framework\Form\FormException;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 *
 * @phpstan-type Rule array{field: string, source: string, equals: string|bool, required: bool}
 */
#[Package('framework')]
final class FormVisibilityCompiler
{
    /**
     * @param array<string, mixed> $conditions
     * @param array<string, \stdClass> $properties
     * @param list<string> $required
     *
     * @return array<string, mixed>
     */
    public static function compile(array $conditions, array $properties, array $required): array
    {
        if ($conditions === []) {
            return [];
        }

        $rules = self::orderedRules($conditions, $properties, $required);
        $constraints = [];
        foreach ($rules as $rule) {
            $constraint = [
                'if' => ['required' => [$rule['source']], 'properties' => [$rule['source'] => ['const' => $rule['equals']]]],
                'else' => ['properties' => [$rule['field'] => false]],
            ];
            if ($rule['required']) {
                $constraint['then'] = ['required' => [$rule['field']]];
                if ($properties[$rule['field']]->type === 'string') {
                    $constraint['then']['properties'] = [$rule['field'] => ['minLength' => 1]];
                }
            }
            $constraints[] = $constraint;
        }

        return ['x-shopwell-visibility' => $rules, 'allOf' => $constraints];
    }

    /**
     * @param array<string, mixed> $conditions
     * @param array<string, \stdClass> $properties
     * @param list<string> $required
     *
     * @return list<Rule>
     */
    private static function orderedRules(array $conditions, array $properties, array $required): array
    {
        $rules = [];
        foreach (array_keys($conditions) as $key) {
            // Emit sources before their dependants, independently of canvas order.
            $chain = [];
            $field = $key;
            while (\array_key_exists($field, $conditions) && !isset($rules[$field])) {
                if (isset($chain[$field])) {
                    throw FormException::invalidDesign('Circular visibility condition: ' . $field);
                }
                $condition = $conditions[$field];
                $source = $condition['source'] ?? null;
                if (!\is_string($source) || !isset($properties[$source])) {
                    throw FormException::invalidDesign('Unknown visibility source for field: ' . $field);
                }
                $answer = self::comparisonValue($properties[$source], $condition['equals'] ?? null, $field);
                $chain[$field] = ['field' => $field, 'source' => $source, 'equals' => $answer, 'required' => \in_array($field, $required, true)];
                $field = $source;
            }

            $rules += array_reverse($chain, true);
        }

        return array_values($rules);
    }

    private static function comparisonValue(\stdClass $source, mixed $answer, string $field): bool|string
    {
        if ($source->type === 'boolean' && \is_bool($answer)) {
            return $answer;
        }

        if ($source->type === 'string' && \is_string($answer) && \in_array($answer, array_column($source->oneOf ?? [], 'const'), true)) {
            return $answer;
        }

        throw FormException::invalidDesign('Visibility requires a yes/no answer or an existing single-choice value: ' . $field);
    }
}
