<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Api;

use Doctrine\DBAL\Connection;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;
use Shopwell\Core\Framework\ApprovalFlow\Api\ApprovalTaskController;
use Shopwell\Core\Framework\ApprovalFlow\Api\ApprovalTaskDecisionRequest;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalOutcome;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceService;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceStatus;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Operation\ApprovalInstanceCommandResult;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ProgressApprovalInstanceMessage;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;
use Symfony\Component\Messenger\Envelope;
use Symfony\Component\Messenger\MessageBusInterface;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(ApprovalTaskController::class)]
class ApprovalTaskControllerTest extends TestCase
{
    private ApprovalInstanceCommandResult $receipt;

    private ApprovalTaskDecisionRequest $payload;

    protected function setUp(): void
    {
        $this->payload = new ApprovalTaskDecisionRequest();
        $this->payload->commandId = Uuid::randomHex();
        $this->payload->expectedVersion = 2;
        $this->payload->outcome = ApprovalOutcome::Approved;
        $this->receipt = new ApprovalInstanceCommandResult(Uuid::randomHex(), $this->payload->commandId, ApprovalInstanceStatus::Running, 3);
    }

    public function testSuccessfulDecisionQueuesAnInstanceWakeupAndReturnsItsReceipt(): void
    {
        $instances = static::createStub(ApprovalInstanceService::class);
        $instances->method('decide')->willReturn($this->receipt);
        $bus = static::createStub(MessageBusInterface::class);
        $messages = [];
        $bus->method('dispatch')->willReturnCallback(static function (object $message) use (&$messages): Envelope {
            $messages[] = $message;

            return new Envelope($message);
        });
        $controller = $this->controller($instances, $bus);

        $response = $controller->decide($this->receipt->instanceId, Uuid::randomHex(), $this->payload, Context::createDefaultContext());

        static::assertSame(200, $response->getStatusCode());
        static::assertCount(1, $messages);
        static::assertInstanceOf(ProgressApprovalInstanceMessage::class, $messages[0]);
        static::assertSame($this->receipt->instanceId, $messages[0]->instanceId);
        static::assertJsonStringEqualsJsonString(json_encode($this->receipt, \JSON_THROW_ON_ERROR), (string) $response->getContent());
    }

    public function testAnOuterTransactionDefersTheInstanceToTheScheduledScan(): void
    {
        $instances = static::createStub(ApprovalInstanceService::class);
        $instances->method('decide')->willReturn($this->receipt);
        $bus = static::createMock(MessageBusInterface::class);
        $bus->expects($this->never())->method('dispatch');
        $controller = $this->controller($instances, $bus, transactionActive: true);

        $response = $controller->decide($this->receipt->instanceId, Uuid::randomHex(), $this->payload, Context::createDefaultContext());

        static::assertSame(200, $response->getStatusCode());
    }

    public function testFailedDispatchDoesNotTurnACommittedDecisionIntoAnError(): void
    {
        $instances = static::createStub(ApprovalInstanceService::class);
        $instances->method('decide')->willReturn($this->receipt);
        $bus = static::createMock(MessageBusInterface::class);
        $bus->expects($this->once())->method('dispatch')->willThrowException(new \RuntimeException('Transport unavailable.'));
        $controller = $this->controller($instances, $bus);

        $response = $controller->decide($this->receipt->instanceId, Uuid::randomHex(), $this->payload, Context::createDefaultContext());

        static::assertSame(200, $response->getStatusCode());
        static::assertJsonStringEqualsJsonString(json_encode($this->receipt, \JSON_THROW_ON_ERROR), (string) $response->getContent());
    }

    public function testARejectedCommandDoesNotQueueAProgressionWakeup(): void
    {
        $failure = ApprovalFlowException::instanceVersionConflict($this->receipt->instanceId, 2, 3);
        $instances = static::createStub(ApprovalInstanceService::class);
        $instances->method('decide')->willThrowException($failure);
        $bus = static::createMock(MessageBusInterface::class);
        $bus->expects($this->never())->method('dispatch');
        $controller = $this->controller($instances, $bus);

        $this->expectExceptionObject($failure);
        $controller->decide($this->receipt->instanceId, Uuid::randomHex(), $this->payload, Context::createDefaultContext());
    }

    private function controller(ApprovalInstanceService $instances, MessageBusInterface $bus, bool $transactionActive = false): ApprovalTaskController
    {
        $connection = static::createStub(Connection::class);
        $connection->method('isTransactionActive')->willReturn($transactionActive);

        return new ApprovalTaskController($instances, $connection, $bus, new NullLogger());
    }
}
