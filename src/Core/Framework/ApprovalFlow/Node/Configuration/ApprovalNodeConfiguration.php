<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Configuration;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\Assignee\ApprovalAssigneeSourceConfiguration;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Task\Assignee\UserAssigneeSource;
use Shopwell\Core\Framework\Log\Package;

/**
 * Compiled approval rules shared by compilers, executors and task-planning intents.
 */
#[Package('framework')]
final readonly class ApprovalNodeConfiguration implements ReleaseDependentNodeConfiguration
{
    public const SINGLE = 'core:single';

    public const ALL = 'core:all';

    public const ANY = 'core:any';

    public const REJECT_VETO = 'veto';

    public const EMPTY_INCIDENT = 'incident';

    public const EMPTY_SKIP = 'skip';

    /**
     * @var list<string>
     */
    public array $userIds;

    /**
     * @var list<ApprovalFieldConfiguration>
     */
    public array $fields;

    /**
     * @var list<ApprovalAssigneeSourceConfiguration>
     */
    public array $sources;

    /**
     * @param list<string> $userIds
     * @param list<ApprovalFieldConfiguration> $fields
     * @param list<ApprovalAssigneeSourceConfiguration> $sources
     * @param self::EMPTY_INCIDENT|self::EMPTY_SKIP $emptyAssignees
     */
    public function __construct(
        array $userIds,
        public string $policy,
        array $fields,
        public string $emptyAssignees,
        public string $policyVersion = '1.0.0',
        public ?ApprovalTimeout $timeout = null,
        array $sources = [],
    ) {
        if ($userIds === [] && $sources === []) {
            throw ApprovalFlowException::emptyApprovalAssignees();
        }

        // Copy list entries by value so callers cannot change the rules through array references.
        $this->userIds = array_map(static fn (string $userId): string => $userId, $userIds);
        $this->sources = array_map(static fn (ApprovalAssigneeSourceConfiguration $source): ApprovalAssigneeSourceConfiguration => $source, $sources);
        $this->fields = array_map(static fn (ApprovalFieldConfiguration $field): ApprovalFieldConfiguration => $field, $fields);
    }

    /**
     * Fixed reviewers precede resolved groups, including for sequential approval.
     *
     * @return iterable<ApprovalAssigneeSourceConfiguration>
     */
    public function assigneeSources(): iterable
    {
        if ($this->userIds !== []) {
            yield UserAssigneeSource::configuration($this->userIds);
        }

        yield from $this->sources;
    }

    public function collectDependencies(NodeReleaseDependencies $dependencies): void
    {
        $dependencies->addPolicy($this->policy, $this->policyVersion);
        if ($this->timeout !== null) {
            $dependencies->addTimeoutPolicy($this->timeout->policy);
        }
        foreach ($this->assigneeSources() as $source) {
            $dependencies->addAssigneeSource($source->identity);
        }
    }

    /**
     * @return array{
     *     userIds: list<string>,
     *     policy: string,
     *     policyVersion: string,
     *     reject: 'veto',
     *     fields: list<array{field: string, access: 'hidden'|'readOnly'|'editable', required: bool}>,
     *     emptyAssignees: self::EMPTY_INCIDENT|self::EMPTY_SKIP,
     *     sources?: list<array{identity: string, optionsJson: string}>,
     *     timeout?: array{minutes: int, policy: string}
     * }
     */
    public function jsonSerialize(): array
    {
        return [
            'userIds' => $this->userIds,
            ...($this->sources === [] ? [] : ['sources' => array_map(static fn (ApprovalAssigneeSourceConfiguration $source): array => $source->jsonSerialize(), $this->sources)]),
            'policy' => $this->policy,
            'policyVersion' => $this->policyVersion,
            'reject' => self::REJECT_VETO,
            'fields' => array_map(static fn (ApprovalFieldConfiguration $field): array => $field->jsonSerialize(), $this->fields),
            'emptyAssignees' => $this->emptyAssignees,
            ...($this->timeout === null ? [] : ['timeout' => $this->timeout->jsonSerialize()]),
        ];
    }
}
