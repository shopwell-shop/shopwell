<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Copy;

use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\ApprovalFieldConfiguration;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\NodeConfigurationDependencies;
use Shopwell\Core\Framework\Log\Package;

#[Package('framework')]
final readonly class CopyNodeConfiguration implements NodeConfigurationDependencies
{
    public const TYPE = 'core:copy';
    public const VERSION = '1.0.0';

    /**
     * @param non-empty-list<string> $recipientIds
     * @param list<ApprovalFieldConfiguration> $fields
     */
    public function __construct(public array $recipientIds, public array $fields)
    {
    }

    public function serviceClasses(): array
    {
        return [ApprovalCopyDelivery::class];
    }

    /**
     * @return array{recipientIds: non-empty-list<string>, fields: list<array{field: string, access: string, required: bool}>}
     */
    public function jsonSerialize(): array
    {
        return [
            'recipientIds' => $this->recipientIds,
            'fields' => array_map(static fn (ApprovalFieldConfiguration $field): array => $field->jsonSerialize(), $this->fields),
        ];
    }
}
