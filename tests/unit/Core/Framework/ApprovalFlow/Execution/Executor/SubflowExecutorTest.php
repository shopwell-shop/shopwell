<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Execution\Executor;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Effect\AdvanceEffect;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Effect\CallSubflowEffect;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Executor\SubflowExecutor;
use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\CoreNodeType;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\StartNodeConfiguration;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\SubflowNodeConfiguration;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(SubflowExecutor::class)]
class SubflowExecutorTest extends TestCase
{
    public function testCallsTheConfiguredReleaseOnFirstEntry(): void
    {
        $executor = new SubflowExecutor();
        $releaseId = Uuid::randomHex();

        static::assertSame(CoreNodeType::SUBFLOW, $executor->getType());
        static::assertSame('1.0.0', $executor->getVersion());
        static::assertEquals(new CallSubflowEffect($releaseId), $executor->enter(new SubflowNodeConfiguration($releaseId)));
    }

    public function testContinuesAfterTheSubflowReturns(): void
    {
        $effect = (new SubflowExecutor())->enter(
            new SubflowNodeConfiguration(Uuid::randomHex()),
            new NodeExecutionContext(subflowApproved: true),
        );

        static::assertInstanceOf(AdvanceEffect::class, $effect);
    }

    public function testRejectsConfigurationFromAnotherNodeType(): void
    {
        $this->expectExceptionObject(ApprovalFlowException::invalidNodeExecutor(SubflowExecutor::class, 'Expected SubflowNodeConfiguration.'));

        (new SubflowExecutor())->enter(new StartNodeConfiguration('payment:transfer'));
    }
}
