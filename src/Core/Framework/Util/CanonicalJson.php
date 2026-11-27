<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Util;

use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final class CanonicalJson
{
    public static function encode(mixed $value): string
    {
        return json_encode(self::orderKeys($value), \JSON_THROW_ON_ERROR | \JSON_UNESCAPED_UNICODE | \JSON_UNESCAPED_SLASHES | \JSON_PRESERVE_ZERO_FRACTION);
    }

    private static function orderKeys(mixed $value): mixed
    {
        if ($value instanceof \stdClass) {
            $properties = get_object_vars($value);
            ksort($properties, \SORT_STRING);
            $ordered = new \stdClass();
            foreach ($properties as $key => $property) {
                $ordered->{$key} = self::orderKeys($property);
            }

            return $ordered;
        }
        if (\is_array($value)) {
            return array_map(self::orderKeys(...), $value);
        }

        return $value;
    }
}
