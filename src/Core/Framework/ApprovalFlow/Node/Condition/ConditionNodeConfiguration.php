<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Condition;

use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\NodeConfigurationDependencies;
use Shopwell\Core\Framework\Log\Package;

/**
 * @phpstan-import-type Comparison from ConditionOperator
 *
 * @phpstan-type Branch object{id: string, label: string, groups: non-empty-list<non-empty-list<Comparison>>}
 *
 * @internal
 */
#[Package('framework')]
final readonly class ConditionNodeConfiguration implements NodeConfigurationDependencies
{
    public const TYPE = 'core:condition';
    public const VERSION = '1.0.0';
    public const FALLBACK = 'fallback';

    /**
     * @param non-empty-list<Branch> $branches
     * @param list<class-string> $operatorClasses
     */
    public function __construct(public array $branches, private array $operatorClasses = [])
    {
    }

    public function serviceClasses(): array
    {
        return $this->operatorClasses;
    }

    /**
     * @template T of object
     *
     * @param list<object{groups: list<list<T>>}> $branches
     *
     * @return \Generator<string, T>
     */
    public static function comparisons(array $branches): \Generator
    {
        foreach ($branches as $branch => $configuration) {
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
