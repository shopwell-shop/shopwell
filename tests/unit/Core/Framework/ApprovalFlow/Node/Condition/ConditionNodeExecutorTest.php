<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Node\Condition;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionNodeConfiguration;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionNodeExecutor;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(ConditionNodeExecutor::class)]
class ConditionNodeExecutorTest extends TestCase
{
    #[DataProvider('purchases')]
    public function testPurchaseRouting(string $form, string $output, string $configurationPath): void
    {
        $effect = (new ConditionNodeExecutor())->enter($this->configuration(), new NodeExecutionContext($form));
        static::assertSame([$output], $effect->outputPorts);
        static::assertSame($configurationPath, $effect->configurationPath);
    }

    public static function purchases(): iterable
    {
        yield 'first matching branch takes precedence' => ['{"category":"equipment","quantity":10}', 'capital', '/branches/0/groups/0'];
        yield 'category alone is insufficient for the first group' => ['{"category":"equipment","quantity":9}', 'equipment', '/branches/1/groups/0'];
        yield 'integer written with a decimal point has the same quantity' => ['{"category":"equipment","quantity":10.0}', 'capital', '/branches/0/groups/0'];
        yield 'alternative group matches independently' => ['{"category":"property","quantity":1}', 'capital', '/branches/0/groups/1'];
        yield 'no matching group uses the default' => ['{"category":"supplies","quantity":10}', 'fallback', '/branches'];
    }

    public function testFallbackExplainsTheFirstMismatchInEachGroupInPriorityOrder(): void
    {
        $executor = new ConditionNodeExecutor();
        $quantity = (object) ['field' => 'quantity', 'operator' => '>=', 'value' => 10];
        $category = (object) ['field' => 'category', 'operator' => '=', 'value' => 'equipment'];
        $budget = (object) ['field' => 'budget', 'currencyField' => 'unit', 'currency' => 'CNY', 'operator' => '>=', 'value' => 100];
        $configuration = new ConditionNodeConfiguration([
            (object) ['id' => 'capital', 'label' => 'Capital', 'groups' => [[$category, $quantity], [$budget]]],
            (object) ['id' => 'bulk', 'label' => 'Bulk', 'groups' => [[$quantity, $category]]],
        ]);
        $form = '{"quantity":9,"category":"equipment","budget":200,"unit":"EUR"}';

        $effect = $executor->enter($configuration, new NodeExecutionContext($form, explainRouting: true));

        static::assertSame(['fallback'], $effect->outputPorts);
        static::assertSame([
            '/branches/0/groups/0/1/value',
            '/branches/0/groups/1/0/currency',
            '/branches/1/groups/0/0/value',
        ], $effect->unmatchedPaths);
        static::assertSame([], $executor->enter($configuration, new NodeExecutionContext($form))->unmatchedPaths);
    }

    public function testMatchingAnAlternativeDiscardsEarlierMissesAndSkipsLaterBranches(): void
    {
        $effect = (new ConditionNodeExecutor())->enter($this->configuration(), new NodeExecutionContext('{"category":"property"}', explainRouting: true));

        static::assertSame(['capital'], $effect->outputPorts);
        static::assertSame('/branches/0/groups/1', $effect->configurationPath);
        static::assertSame([], $effect->unmatchedPaths);
    }

    public function testMissingQuantityCannotFallThroughToAnotherReviewer(): void
    {
        $this->expectExceptionObject(ApprovalFlowException::invalidRequestForm('/quantity', 'Missing or invalid condition field.'));
        (new ConditionNodeExecutor())->enter($this->configuration(), new NodeExecutionContext('{"category":"equipment"}'));
    }

    private function configuration(): ConditionNodeConfiguration
    {
        $equipment = (object) ['field' => 'category', 'operator' => '=', 'value' => 'equipment'];
        $quantity = (object) ['field' => 'quantity', 'operator' => '>=', 'value' => 10];
        $property = (object) ['field' => 'category', 'operator' => '=', 'value' => 'property'];

        return new ConditionNodeConfiguration([
            (object) ['id' => 'capital', 'label' => 'Capital', 'groups' => [[$equipment, $quantity], [$property]]],
            (object) ['id' => 'equipment', 'label' => 'Equipment', 'groups' => [[$equipment]]],
        ]);
    }
}
