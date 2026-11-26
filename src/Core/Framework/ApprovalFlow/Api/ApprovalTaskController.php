<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Api;

use Doctrine\DBAL\Connection;
use Psr\Log\LoggerInterface;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceService;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Operation\ApprovalInstanceCommandResult;
use Shopwell\Core\Framework\ApprovalFlow\Execution\ProgressApprovalInstanceMessage;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Routing\ApiRouteScope;
use Shopwell\Core\PlatformRequest;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Attribute\MapQueryParameter;
use Symfony\Component\HttpKernel\Attribute\MapRequestPayload;
use Symfony\Component\Messenger\MessageBusInterface;
use Symfony\Component\Routing\Attribute\Route;

/**
 * @internal
 */
#[Package('framework')]
#[Route(defaults: [PlatformRequest::ATTRIBUTE_ROUTE_SCOPE => [ApiRouteScope::ID]])]
class ApprovalTaskController
{
    public function __construct(
        private readonly ApprovalInstanceService $instances,
        private readonly Connection $connection,
        private readonly MessageBusInterface $messageBus,
        private readonly LoggerInterface $logger,
    ) {
    }

    #[Route(path: '/api/_action/approval-flow/instances/{instanceId}/tasks/{taskId}/decide', name: 'api.action.approval_flow.task.decide', defaults: [PlatformRequest::ATTRIBUTE_ACL => [ApprovalInstanceService::DECIDE_PRIVILEGE]], methods: [Request::METHOD_POST])]
    public function decide(
        string $instanceId,
        string $taskId,
        #[MapRequestPayload(validationFailedStatusCode: Response::HTTP_BAD_REQUEST)]
        ApprovalTaskDecisionRequest $payload,
        Context $context,
    ): JsonResponse {
        $receipt = $this->instances->decide(
            $instanceId,
            $taskId,
            $payload->commandId,
            $payload->expectedVersion,
            $payload->outcome,
            $payload->reason,
            $context,
        );

        $this->queueProgression($receipt);

        return new JsonResponse($receipt);
    }

    #[Route(path: '/api/_action/approval-flow/instances/{instanceId}/tasks/{taskId}/return-targets', name: 'api.action.approval_flow.task.return_targets', defaults: [PlatformRequest::ATTRIBUTE_ACL => [ApprovalInstanceService::DECIDE_PRIVILEGE]], methods: [Request::METHOD_GET])]
    public function returnTargets(string $instanceId, string $taskId, Context $context): JsonResponse
    {
        return new JsonResponse(['data' => $this->instances->returnTargets($instanceId, $taskId, $context)]);
    }

    #[Route(path: '/api/_action/approval-flow/instances/{instanceId}/tasks/{taskId}/return', name: 'api.action.approval_flow.task.return', defaults: [PlatformRequest::ATTRIBUTE_ACL => [ApprovalInstanceService::DECIDE_PRIVILEGE]], methods: [Request::METHOD_POST])]
    public function returnApproval(
        string $instanceId,
        string $taskId,
        #[MapRequestPayload(validationFailedStatusCode: Response::HTTP_BAD_REQUEST)]
        ApprovalTaskReturnRequest $payload,
        Context $context,
    ): JsonResponse {
        return new JsonResponse($this->instances->returnApproval(
            $instanceId,
            $taskId,
            $payload->commandId,
            $payload->expectedVersion,
            $payload->targetExecutionId,
            $payload->reason,
            $context,
        ));
    }

    #[Route(path: '/api/_action/approval-flow/instances/{instanceId}/tasks/{taskId}/transfer-candidates', name: 'api.action.approval_flow.task.transfer_candidates', defaults: [PlatformRequest::ATTRIBUTE_ACL => [ApprovalInstanceService::DECIDE_PRIVILEGE]], methods: [Request::METHOD_GET])]
    public function transferCandidates(string $instanceId, string $taskId, Context $context, #[MapQueryParameter] string $term = ''): JsonResponse
    {
        return new JsonResponse(['data' => $this->instances->transferCandidates($instanceId, $taskId, $term, $context)]);
    }

    #[Route(path: '/api/_action/approval-flow/instances/{instanceId}/tasks/{taskId}/transfer', name: 'api.action.approval_flow.task.transfer', defaults: [PlatformRequest::ATTRIBUTE_ACL => [ApprovalInstanceService::DECIDE_PRIVILEGE]], methods: [Request::METHOD_POST])]
    public function transferTask(
        string $instanceId,
        string $taskId,
        #[MapRequestPayload(validationFailedStatusCode: Response::HTTP_BAD_REQUEST)]
        ApprovalTaskAssignmentRequest $payload,
        Context $context,
    ): JsonResponse {
        return new JsonResponse($this->instances->transferTask(
            $instanceId,
            $taskId,
            $payload->commandId,
            $payload->expectedVersion,
            $payload->assigneeId,
            $payload->reason,
            $context,
        ));
    }

    #[Route(path: '/api/_action/approval-flow/instances/{instanceId}/tasks/{taskId}/add-sign', name: 'api.action.approval_flow.task.add_sign', defaults: [PlatformRequest::ATTRIBUTE_ACL => [ApprovalInstanceService::DECIDE_PRIVILEGE]], methods: [Request::METHOD_POST])]
    public function addSign(
        string $instanceId,
        string $taskId,
        #[MapRequestPayload(validationFailedStatusCode: Response::HTTP_BAD_REQUEST)]
        ApprovalTaskAssignmentRequest $payload,
        Context $context,
    ): JsonResponse {
        return new JsonResponse($this->instances->addSign(
            $instanceId,
            $taskId,
            $payload->commandId,
            $payload->expectedVersion,
            $payload->assigneeId,
            $payload->reason,
            $context,
        ));
    }

    #[Route(path: '/api/_action/approval-flow/instances/{instanceId}/tasks/{taskId}/approve-and-add-sign', name: 'api.action.approval_flow.task.approve_and_add_sign', defaults: [PlatformRequest::ATTRIBUTE_ACL => [ApprovalInstanceService::DECIDE_PRIVILEGE]], methods: [Request::METHOD_POST])]
    public function approveAndAddSign(
        string $instanceId,
        string $taskId,
        #[MapRequestPayload(validationFailedStatusCode: Response::HTTP_BAD_REQUEST)]
        ApprovalTaskAssignmentRequest $payload,
        Context $context,
    ): JsonResponse {
        $receipt = $this->instances->approveAndAddSign(
            $instanceId,
            $taskId,
            $payload->commandId,
            $payload->expectedVersion,
            $payload->assigneeId,
            $payload->reason,
            $context,
        );
        $this->queueProgression($receipt);

        return new JsonResponse($receipt);
    }

    private function queueProgression(ApprovalInstanceCommandResult $receipt): void
    {
        // A caller-owned transaction can still roll back. The scheduled scan will discover committed work.
        if (!$this->connection->isTransactionActive()) {
            try {
                $this->messageBus->dispatch(new ProgressApprovalInstanceMessage($receipt->instanceId));
            } catch (\Throwable $exception) {
                $this->logger->warning('Could not queue approval progression.', [
                    'instanceId' => $receipt->instanceId,
                    'commandId' => $receipt->commandId,
                    'exception' => $exception,
                ]);
            }
        }
    }
}
