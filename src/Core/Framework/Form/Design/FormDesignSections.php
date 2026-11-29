<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form\Design;

use Shopwell\Core\Framework\Form\FormException;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final class FormDesignSections
{
    /**
     * @return list<array{id: string, title: string, rowCount: int}>
     */
    public static function normalize(mixed $sections, int $rowCount): array
    {
        if (!\is_array($sections) || !array_is_list($sections)) {
            throw FormException::invalidDesign('Sections must be a list.');
        }
        $byId = [];
        foreach ($sections as $section) {
            if ($section instanceof \stdClass) {
                $section = get_object_vars($section);
            }
            if (!\is_array($section) || !\is_string($section['id'] ?? null) || $section['id'] === '' || isset($byId[$section['id']])
                || !\is_string($section['title'] ?? null) || trim($section['title']) === '' || !\is_int($section['rowCount'] ?? null) || $section['rowCount'] < 0) {
                throw FormException::invalidDesign('Each section requires a unique ID, a title and a nonnegative row count.');
            }
            $byId[$section['id']] = ['id' => $section['id'], 'title' => $section['title'], 'rowCount' => $section['rowCount']];
        }
        if ($byId !== [] && array_sum(array_column($byId, 'rowCount')) !== $rowCount) {
            throw FormException::invalidDesign('The sections must cover every row in order.');
        }

        return array_values($byId);
    }
}
