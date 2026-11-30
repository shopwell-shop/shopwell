<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Api;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Form\ApprovalFormResubmission;
use Shopwell\Core\Framework\ApprovalFlow\Form\ApprovalFormSubmissionService;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Routing\ApiRouteScope;
use Shopwell\Core\Framework\Uuid\Uuid;
use Shopwell\Core\PlatformRequest;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\Routing\Attribute\Route;

/**
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Api\ApprovalFormControllerTest
 */
#[Package('framework')]
#[Route(defaults: [PlatformRequest::ATTRIBUTE_ROUTE_SCOPE => [ApiRouteScope::ID], PlatformRequest::ATTRIBUTE_ACL => ['approval_flow:submit']])]
class ApprovalFormController
{
    public function __construct(
        private readonly ApprovalFormSubmissionService $forms,
        private readonly ApprovalFormResubmission $resubmission,
    ) {
    }

    #[Route(path: '/api/_action/approval-flow/forms', name: 'api.action.approval_flow.form.list', methods: [Request::METHOD_GET])]
    public function list(): JsonResponse
    {
        return new JsonResponse(['data' => $this->forms->available()]);
    }

    #[Route(path: '/api/_action/approval-flow/form-drafts', name: 'api.action.approval_flow.form_draft.list', methods: [Request::METHOD_GET])]
    public function drafts(Request $request, Context $context): JsonResponse
    {
        $limit = $request->query->getInt('limit', 25);
        $offset = $request->query->getInt('offset', 0);
        if ($limit < 1 || $limit > 100 || $offset < 0) {
            throw ApprovalFlowException::invalidRequestQuery('Limit must be between 1 and 100 and offset must be nonnegative.');
        }

        return new JsonResponse($this->forms->drafts($context, trim($request->query->getString('term')), $limit, $offset));
    }

    #[Route(path: '/api/_action/approval-flow/form-drafts/{id}', name: 'api.action.approval_flow.form_draft.resume', requirements: ['id' => '[0-9a-f]{32}'], methods: [Request::METHOD_GET])]
    public function resumeDraft(string $id, Context $context): JsonResponse
    {
        return new JsonResponse($this->forms->resumeDraft($id, $context));
    }

    #[Route(path: '/api/_action/approval-flow/form-drafts/{id}', name: 'api.action.approval_flow.form_draft.rename', requirements: ['id' => '[0-9a-f]{32}'], methods: [Request::METHOD_PATCH])]
    public function renameDraft(string $id, Request $request, Context $context): Response
    {
        $title = trim($request->getPayload()->getString('title'));
        if ($title === '' || mb_strlen($title) > 255) {
            throw ApprovalFlowException::invalidRequestForm('/title', 'A draft title of 1 to 255 characters is required.');
        }
        $this->forms->renameDraft($id, $this->draftRevision($request), $title, $context);

        return new Response(status: Response::HTTP_NO_CONTENT);
    }

    #[Route(path: '/api/_action/approval-flow/form-drafts/{id}', name: 'api.action.approval_flow.form_draft.delete', requirements: ['id' => '[0-9a-f]{32}'], methods: [Request::METHOD_DELETE])]
    public function deleteDraft(string $id, Request $request, Context $context): Response
    {
        $this->forms->deleteDraft($id, $this->draftRevision($request), $context);

        return new Response(status: Response::HTTP_NO_CONTENT);
    }

    #[Route(path: '/api/_action/approval-flow/forms/{type}/{version}/drafts/{submissionId}', name: 'api.action.approval_flow.form_draft.save', requirements: ['submissionId' => '[0-9a-f]{32}'], methods: [Request::METHOD_PUT])]
    public function saveDraft(string $type, string $version, string $submissionId, Request $request, Context $context): JsonResponse
    {
        $payload = $this->formPayload($request);
        $revision = $this->forms->saveDraft($type, $version, $payload['bindingId'], $submissionId, $payload['values'], $payload['draftRevision'], $context);

        return new JsonResponse(['revision' => $revision]);
    }

    #[Route(path: '/api/_action/approval-flow/requests/{requestId}/resubmission-form', name: 'api.action.approval_flow.form.resubmission', requirements: ['requestId' => '[0-9a-f]{32}'], defaults: [PlatformRequest::ATTRIBUTE_ACL => ['approval_flow:access', 'approval_flow:submit']], methods: [Request::METHOD_GET])]
    public function resubmission(string $requestId, Context $context): JsonResponse
    {
        return new JsonResponse($this->resubmission->prepare($requestId, $context));
    }

    #[Route(path: '/api/_action/approval-flow/forms/{type}/{version}', name: 'api.action.approval_flow.form.active', methods: [Request::METHOD_GET])]
    public function active(string $type, string $version, Context $context): JsonResponse
    {
        $binding = $this->forms->active($type, $version, $context);

        return new JsonResponse([
            'bindingId' => $binding->getId(),
            'releaseId' => $binding->getReleaseId(),
            'schema' => json_decode($binding->getFormSchema(), flags: \JSON_THROW_ON_ERROR),
        ]);
    }

    #[Route(path: '/api/_action/approval-flow/forms/{type}/{version}/submissions/{submissionId}/withdraw', name: 'api.action.approval_flow.form.withdraw', requirements: ['submissionId' => '[0-9a-f]{32}'], methods: [Request::METHOD_POST])]
    public function withdraw(string $type, string $version, string $submissionId, Request $request, Context $context): Response
    {
        $reason = $request->getPayload()->get('reason');
        if (!\is_string($reason) || trim($reason) === '' || mb_strlen(trim($reason)) > 255) {
            throw ApprovalFlowException::invalidInstanceCommand('A withdrawal reason of 1 to 255 characters is required.');
        }
        $this->forms->withdraw($type, $version, $submissionId, trim($reason), $context);

        return new Response(status: Response::HTTP_NO_CONTENT);
    }

    #[Route(path: '/api/_action/approval-flow/forms/{type}/{version}/submissions/{submissionId}', name: 'api.action.approval_flow.form.submit', requirements: ['submissionId' => '[0-9a-f]{32}'], methods: [Request::METHOD_PUT])]
    public function submit(string $type, string $version, string $submissionId, Request $request, Context $context): JsonResponse
    {
        $payload = $this->formPayload($request);
        $submission = $this->forms->submit($type, $version, $payload['bindingId'], $submissionId, $payload['values'], $context, $payload['draftRevision']);

        return new JsonResponse(['requestId' => $submission->getId(), 'instanceId' => $submission->getInstanceId()]);
    }

    private function draftRevision(Request $request): int
    {
        $revision = $request->query->getInt('revision');
        if ($revision < 1) {
            throw ApprovalFlowException::invalidRequestQuery('A positive draft revision is required.');
        }

        return $revision;
    }

    /**
     * @return array{bindingId: string, values: \stdClass, draftRevision: int}
     */
    private function formPayload(Request $request): array
    {
        // Preserve nested JSON objects and lists, including empty ones.
        $payload = json_decode($request->getContent());
        if (!$payload instanceof \stdClass || !\is_string($payload->bindingId ?? null) || !Uuid::isValid($payload->bindingId)) {
            throw ApprovalFlowException::invalidRequestForm('/bindingId', 'A binding ID is required.');
        }
        if (!($payload->values ?? null) instanceof \stdClass) {
            throw ApprovalFlowException::invalidRequestForm('/values', 'An object of form values is required.');
        }
        $payload->draftRevision ??= 0;
        if (!\is_int($payload->draftRevision) || $payload->draftRevision < 0) {
            throw ApprovalFlowException::invalidRequestForm('/draftRevision', 'A nonnegative draft revision is required.');
        }

        return ['bindingId' => $payload->bindingId, 'values' => $payload->values, 'draftRevision' => $payload->draftRevision];
    }
}
