<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\NodeConfiguration;
use Shopwell\Core\Framework\Log\Package;

/**
 * @phpstan-type Comparison object{field: string, operator: '='|'!='|'<'|'<='|'>'|'>='|'selected'|'notSelected'|'before'|'on'|'after', value: string|int|float|bool, currencyField?: string, currency?: string}
 * @phpstan-type Branch object{id: string, label: string, groups: non-empty-list<non-empty-list<Comparison>>}
 *
 * @internal
 */
#[Package('framework')]
final readonly class ConditionNodeConfiguration implements NodeConfiguration
{
    public const TYPE = 'core:condition';
    public const VERSION = '1.0.0';
    public const FALLBACK = 'fallback';

    /**
     * @param non-empty-list<Branch> $branches
     */
    public function __construct(public array $branches)
    {
    }

    /**
     * @return \Generator<string, Comparison>
     */
    public function comparisons(): \Generator
    {
        foreach ($this->branches as $branch => $configuration) {
            foreach ($configuration->groups as $group => $rules) {
                foreach ($rules as $position => $rule) {
                    yield "/branches/{$branch}/groups/{$group}/{$position}" => $rule;
                }
            }
        }
    }

    /**
     * @return array{branches: non-empty-list<Branch>}
     */
    public function jsonSerialize(): array
    {
        return ['branches' => $this->branches];
    }
}
