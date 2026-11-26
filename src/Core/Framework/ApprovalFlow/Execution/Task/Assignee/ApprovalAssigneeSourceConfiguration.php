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

    /**
     * @return array{identity: string, optionsJson: string}
     */
    public function jsonSerialize(): array
    {
        return ['identity' => $this->identity, 'optionsJson' => $this->optionsJson];
    }
}
