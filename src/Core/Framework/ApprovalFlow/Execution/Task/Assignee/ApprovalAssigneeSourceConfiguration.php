<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Task\Assignee;

use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final readonly class ApprovalAssigneeSourceConfiguration implements \JsonSerializable
{
    public function __construct(
        public string $identity,
        public string $optionsJson,
    ) {
    }

    public static function fromOptions(string $identity, \stdClass $options): self
    {
        return new self($identity, json_encode($options, \JSON_THROW_ON_ERROR | \JSON_PRESERVE_ZERO_FRACTION));
    }

    /**
     * @return array{identity: string, optionsJson: string}
     */
    public function jsonSerialize(): array
    {
        return ['identity' => $this->identity, 'optionsJson' => $this->optionsJson];
    }
}
