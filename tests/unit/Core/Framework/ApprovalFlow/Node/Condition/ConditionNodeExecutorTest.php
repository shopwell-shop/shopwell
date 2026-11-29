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
    public function testPurchaseRouting(string $form, string $output): void
    {
        $effect = (new ConditionNodeExecutor(ConditionOperatorFixture::registry()))->enter($this->configuration(), new NodeExecutionContext($form));
        static::assertSame([$output], $effect->outputPorts);
    }

    public static function purchases(): iterable
    {
        yield 'first matching branch takes precedence' => ['{"category":"equipment","quantity":10}', 'capital'];
        yield 'category alone is insufficient for the first group' => ['{"category":"equipment","quantity":9}', 'equipment'];
        yield 'integer written with a decimal point has the same quantity' => ['{"category":"equipment","quantity":10.0}', 'capital'];
        yield 'alternative group matches independently' => ['{"category":"property","quantity":1}', 'capital'];
        yield 'no matching group uses the default' => ['{"category":"supplies","quantity":10}', 'fallback'];
    }

    public function testMissingQuantityCannotFallThroughToAnotherReviewer(): void
    {
        $this->expectExceptionObject(ApprovalFlowException::invalidRequestForm('/quantity', 'Missing or invalid condition field.'));
        (new ConditionNodeExecutor(ConditionOperatorFixture::registry()))->enter($this->configuration(), new NodeExecutionContext('{"category":"equipment"}'));
    }

    #[DataProvider('selections')]
    public function testChoiceRouting(string $form, string $port): void
    {
        $configuration = new ConditionNodeConfiguration([
            (object) ['id' => 'train', 'label' => 'Train', 'groups' => [[(object) ['field' => 'mode', 'operator' => 'selected', 'value' => 'rail']]]],
            (object) ['id' => 'other', 'label' => 'Other', 'groups' => [[(object) ['field' => 'mode', 'operator' => 'notSelected', 'value' => 'rail']]]],
        ]);
        $effect = (new ConditionNodeExecutor(ConditionOperatorFixture::registry()))->enter($configuration, new NodeExecutionContext($form));
        static::assertSame([$port], $effect->outputPorts);
    }

    public static function selections(): iterable
    {
        yield 'single selection' => ['{"mode":"rail"}', 'train'];
        yield 'multiple selections' => ['{"mode":["air","rail"]}', 'train'];
        yield 'different selection' => ['{"mode":["air"]}', 'other'];
        yield 'unanswered' => ['{}', 'fallback'];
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
