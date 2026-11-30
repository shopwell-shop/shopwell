<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Form;

use Shopwell\Core\Framework\Api\Context\AdminApiSource;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingEntity;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingStore;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBusinessTypeRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBusinessTypeSpecification;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceStatus;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestCollection;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestEntity;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopwell\Core\Framework\DataAbstractionLayer\Search\Criteria;
use Shopwell\Core\Framework\Form\FormAnswers;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Api\ApprovalFormControllerTest
 */
#[Package('framework')]
class ApprovalFormResubmission
{
    /**
     * @param EntityRepository<ApprovalRequestCollection> $requests
     */
    public function __construct(
        private readonly EntityRepository $requests,
        private readonly ApprovalBusinessTypeRegistry $forms,
        private readonly ApprovalBindingStore $bindings,
    ) {
    }

    public function isAvailable(ApprovalRequestEntity $request, Context $context): bool
    {
        return $this->currentForm($request, $context) !== null;
    }

    /**
     * @return array{entry: array{type: string, version: string, label: ?string, labelSnippet: string}, bindingId: string, schema: mixed, values: \stdClass}
     */
    public function prepare(string $requestId, Context $context): array
    {
        $criteria = (new Criteria([$requestId]))->addAssociation('binding')->addAssociation('instance');
        $request = $this->requests->search($criteria, $context)->first();
        $current = $request === null ? null : $this->currentForm($request, $context);
        if ($request === null || $current === null) {
            throw ApprovalFlowException::requestNotFound($requestId);
        }

        [$binding, $entry] = $current;
        $original = $request->getBinding();
        \assert($original !== null);

        return [
            'entry' => ['type' => $entry->type, 'version' => $entry->version, 'label' => $entry->label, 'labelSnippet' => $entry->labelSnippet],
            'bindingId' => $binding->getId(),
            'schema' => json_decode($binding->getFormSchema(), flags: \JSON_THROW_ON_ERROR),
            'values' => FormAnswers::copy($request->getFormJson(), $original->getFormSchema(), $binding->getFormSchema()),
        ];
    }

    /**
     * @return array{ApprovalBindingEntity, ApprovalBusinessTypeSpecification}|null
     */
    private function currentForm(ApprovalRequestEntity $request, Context $context): ?array
    {
        $source = $context->getSource();
        if ($request->getInstance()?->getStatus() !== ApprovalInstanceStatus::Withdrawn
            || !$source instanceof AdminApiSource || $source->getIntegrationId() !== null
            || $source->getUserId() !== $request->getInitiatorId() || !$context->isAllowed('approval_flow:submit')) {
            return null;
        }

        $original = $request->getBinding();
        \assert($original !== null);
        $type = $original->getBusinessType();
        $revision = $this->bindings->findHead($type, $context)?->getActiveRevision();
        if ($revision === null) {
            return null;
        }

        $binding = $this->bindings->read($type, $revision, $context);
        $entry = $this->forms->find($type, $binding->getBusinessVersion());

        if ($entry === null || $entry->formSchemaHash !== $binding->getFormSchemaHash()) {
            return null;
        }
        if ($entry->version !== $original->getBusinessVersion() && $this->forms->find($type, $original->getBusinessVersion()) === null) {
            return null;
        }

        return [$binding, $entry];
    }
}
