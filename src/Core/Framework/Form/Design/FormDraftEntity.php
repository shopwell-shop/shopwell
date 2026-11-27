<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form\Design;

use Shopwell\Core\Framework\DataAbstractionLayer\Entity;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityIdTrait;
use Shopwell\Core\Framework\Log\Package;

/**
 * @codeCoverageIgnore
 */
#[Package('framework')]
class FormDraftEntity extends Entity
{
    use EntityIdTrait;

    protected string $name;

    protected int $revision;

    protected ?string $publishedId = null;

    /**
     * @var array<string, mixed>
     */
    protected array $design;

    public function getName(): string
    {
        return $this->name;
    }

    public function setName(string $name): void
    {
        $this->name = $name;
    }

    public function getPublishedId(): ?string
    {
        return $this->publishedId;
    }

    public function setPublishedId(?string $publishedId): void
    {
        $this->publishedId = $publishedId;
    }

    public function getRevision(): int
    {
        return $this->revision;
    }

    public function setRevision(int $revision): void
    {
        $this->revision = $revision;
    }

    /**
     * @return array<string, mixed>
     */
    public function getDesign(): array
    {
        return $this->design;
    }

    /**
     * @param array<string, mixed> $design
     */
    public function setDesign(array $design): void
    {
        $this->design = $design;
    }
}
