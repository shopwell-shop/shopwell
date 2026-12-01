<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Execution\Plan;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ApprovalExecutionState;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Node\ApprovalNodeExecutionStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\ActivateRoutes;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\ApprovalExecutionPlan;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\CloseScope;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\CompleteExecution;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\CreateApprovalTasks;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\MarkExecutionAdvanced;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\OpenSubflow;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\RejectInstance;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\ReturnFromSubflow;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Plan\ReturnToApproval;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(ApprovalExecutionPlan::class)]
class ApprovalExecutionPlanTest extends TestCase
{
    public function testCompletingANodeActivatesTheFrozenRoute(): void
    {
        $target = 'end';
        $routes = new ActivateRoutes([['connectionId' => 'edge', 'nextNodeId' => &$target]]);
        $state = new ApprovalExecutionState('execution', 'review', ApprovalNodeExecutionStatus::Waiting);

        $plan = ApprovalExecutionPlan::completeAndActivate($state, $routes);
        $target = 'other';

        static::assertSame($state, $plan->execution);
        static::assertEquals([new CompleteExecution(), new ActivateRoutes([['connectionId' => 'edge', 'nextNodeId' => 'end']])], $plan->steps);
    }

    public function testCompletingAJoinClosesItsOwnScopeBeforeActivatingTheRoute(): void
    {
        $state = new ApprovalExecutionState('execution', 'join', ApprovalNodeExecutionStatus::Waiting, waitingScopeId: 'current');
        $routes = new ActivateRoutes([['connectionId' => 'edge', 'nextNodeId' => 'end']]);

        $plan = ApprovalExecutionPlan::completeAndActivate($state, $routes);

        static::assertEquals([new CloseScope('current'), new CompleteExecution(), $routes], $plan->steps);
    }

    public function testAdvancingACompletedApprovalOnlyMarksItAdvancedAndActivatesItsRoute(): void
    {
        $state = new ApprovalExecutionState('execution', 'review', ApprovalNodeExecutionStatus::Completed, outcome: ApprovalOutcome::Approved);
        $routes = new ActivateRoutes([['connectionId' => 'edge', 'nextNodeId' => 'end']]);

        $plan = ApprovalExecutionPlan::advanceApproval($state, $routes);

        static::assertEquals([new MarkExecutionAdvanced(), $routes], $plan->steps);
    }

    public function testSubflowEndReturnsItsOutcomeToItsOwnScope(): void
    {
        $state = new ApprovalExecutionState('execution', 'end', ApprovalNodeExecutionStatus::Waiting, scopeId: 'child');

        $plan = ApprovalExecutionPlan::completeGraph($state, ApprovalOutcome::Approved);

        static::assertEquals([new ReturnFromSubflow('child', ApprovalOutcome::Approved)], $plan->steps);
    }

    public function testEndCannotCompleteWhileWaitingForItsChildScope(): void
    {
        $state = new ApprovalExecutionState('execution', 'end', ApprovalNodeExecutionStatus::Waiting, waitingScopeId: 'child');
        $this->expectExceptionObject(ApprovalFlowException::invalidExecutionScope('end', 'A child scope must return before the process can complete.'));

        ApprovalExecutionPlan::completeGraph($state, ApprovalOutcome::Approved);
    }

    public function testRejectingAnInstanceDoesNotActivateAnyRoute(): void
    {
        $state = new ApprovalExecutionState('execution', 'review', ApprovalNodeExecutionStatus::Completed, outcome: ApprovalOutcome::Rejected);

        static::assertEquals([new RejectInstance()], ApprovalExecutionPlan::reject($state)->steps);
    }

    public function testReturningUsesThePreparedApprovalTargetAndTasks(): void
    {
        $state = new ApprovalExecutionState('execution', 'review', ApprovalNodeExecutionStatus::Waiting);
        $return = new ReturnToApproval('task', 'previous-execution', 'first-review', new CreateApprovalTasks(['reviewer'], 'core:all', '1.0.0'));

        static::assertSame([$return], ApprovalExecutionPlan::returnToApproval($state, $return)->steps);
    }

    public function testOpeningASubflowUsesTheResolvedReleaseAndStart(): void
    {
        $state = new ApprovalExecutionState('execution', 'call', ApprovalNodeExecutionStatus::Waiting);
        $subflow = new OpenSubflow('release', 'start');

        static::assertSame([$subflow], ApprovalExecutionPlan::openSubflow($state, $subflow)->steps);
    }
}
