<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form;

use Shopwell\Core\Framework\Log\Package;

/**
 * A versioned JSON Schema document, including layout and control annotations.
 */
#[Package('framework')]
final readonly class PublishedForm
{
    public string $id;

    public ?string $title;

    public function __construct(public string $schema)
    {
        try {
            $document = json_decode($schema, flags: \JSON_THROW_ON_ERROR);
        } catch (\JsonException $exception) {
            throw FormException::invalidRelease($exception);
        }
        if (!$document instanceof \stdClass || ($document->type ?? null) !== 'object' || !\is_string($document->{'$id'} ?? null) || trim($document->{'$id'}) === '') {
            throw FormException::invalidRelease();
        }

        $this->id = $document->{'$id'};
        $this->title = \is_string($document->title ?? null) ? $document->title : null;
    }
}
