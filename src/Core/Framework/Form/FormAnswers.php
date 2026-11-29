<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form;

use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final class FormAnswers
{
    public static function visible(\stdClass $answers, string $schema): \stdClass
    {
        $values = clone $answers;
        $document = json_decode($schema, true, flags: \JSON_THROW_ON_ERROR);
        foreach ($document['x-shopwell-visibility'] ?? [] as $rule) {
            if (($values->{$rule['source']} ?? null) !== $rule['equals']) {
                unset($values->{$rule['field']});
            }
        }

        return $values;
    }
}
