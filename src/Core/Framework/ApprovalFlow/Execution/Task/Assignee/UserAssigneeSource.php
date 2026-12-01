<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Task\Assignee;

use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final class UserAssigneeSource implements ApprovalAssigneeSource
{
    public const IDENTITY = 'core:users@1.0.0';

    /**
     * @param non-empty-list<string> $userIds
     */
    public static function configuration(array $userIds): ApprovalAssigneeSourceConfiguration
    {
        return ApprovalAssigneeSourceConfiguration::fromOptions(self::IDENTITY, (object) ['userIds' => $userIds]);
    }

    public function getConfigurationSchema(): string
    {
        return <<<'JSON'
            {
                "type": "object",
                "additionalProperties": false,
                "required": ["userIds"],
                "properties": {
                    "userIds": {
                        "type": "array",
                        "minItems": 1,
                        "uniqueItems": true,
                        "items": {"type": "string", "minLength": 1}
                    }
                }
            }
            JSON;
    }

    public function resolve(\stdClass $options, NodeExecutionContext $context): array
    {
        /** @var non-empty-list<string> $userIds */
        $userIds = $options->userIds;

        return $userIds;
    }
}
