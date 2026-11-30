<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Form;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingEntity;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingStore;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBusinessTypeRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestEntity;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestService;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestStore;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestWithdrawalEvent;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Form\FormAnswers;
use Shopwell\Core\Framework\Form\FormSubmissionDraftStore;
use Shopwell\Core\Framework\Form\PublishedForm;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Util\CanonicalJson;
use Shopwell\Core\Framework\Util\Hasher;
use Symfony\Component\Lock\LockFactory;

/**
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Api\ApprovalFormControllerTest
 */
#[Package('framework')]
class ApprovalFormSubmissionService
{
    public function __construct(
        private readonly ApprovalBusinessTypeRegistry $formEntries,
        private readonly ApprovalBindingStore $bindings,
        private readonly ApprovalRequestService $requests,
        private readonly ApprovalRequestStore $store,
        private readonly LockFactory $locks,
        private readonly FormSubmissionDraftStore $drafts,
    ) {
    }

    /**
     * @return list<array{type: string, version: string, label: ?string, labelSnippet: string}>
     */
    public function available(): array
    {
        $active = $this->bindings->activeSchemaHashes();
        if ($active === []) {
            return [];
        }

        $forms = [];
        foreach ($this->formEntries->all() as $key => $entry) {
            if (($active[$key] ?? null) === $entry->formSchemaHash) {
                $forms[] = ['type' => $entry->type, 'version' => $entry->version, 'label' => $entry->label, 'labelSnippet' => $entry->labelSnippet];
            }
        }

        return $forms;
    }

    public function active(string $type, string $version, Context $context): ApprovalBindingEntity
    {
        $entry = $this->formEntries->get($type, $version);
        $binding = $this->bindings->active($type, $context);
        if ($binding->getBusinessVersion() !== $version || $binding->getFormSchemaHash() !== $entry->formSchemaHash) {
            throw ApprovalFlowException::formBindingChanged($type);
        }

        return $binding;
    }

    /**
     * @return array{data: list<array{id: string, title: string, revision: int, updatedAt: string}>, meta: array{total: int}}
     */
    public function drafts(Context $context, string $term, int $limit, int $offset): array
    {
        return $this->drafts->search($this->requests->initiatorId($context), $term, $limit, $offset);
    }

    public function renameDraft(string $id, int $revision, string $title, Context $context): void
    {
        $this->drafts->rename($id, $this->requests->initiatorId($context), $revision, $title);
    }

    public function deleteDraft(string $id, int $revision, Context $context): void
    {
        $this->drafts->delete($id, $this->requests->initiatorId($context), $revision);
    }

    /**
     * @return array{entry: array{type: string, version: string, label: ?string, labelSnippet: string}, bindingId: string, schema: mixed, values: \stdClass, revision: int, title: string}
     */
    public function resumeDraft(string $id, Context $context): array
    {
        $draft = $this->drafts->find($id, $this->requests->initiatorId($context)) ?? throw ApprovalFlowException::requestNotFound($id);
        $binding = $this->bindings->active($draft['formKey'], $context);
        $entry = $this->formEntries->get($draft['formKey'], $binding->getBusinessVersion());
        if ($entry->formSchemaHash !== $binding->getFormSchemaHash()) {
            throw ApprovalFlowException::formBindingChanged($entry->type);
        }
        $values = json_decode($draft['answers'], flags: \JSON_THROW_ON_ERROR);
        if ($binding->getId() !== $draft['versionId']) {
            $original = $this->bindings->findById($draft['versionId'], $context) ?? throw ApprovalFlowException::formBindingChanged($entry->type);
            $values = FormAnswers::compatibleValues($draft['answers'], $original->getFormSchema(), $binding->getFormSchema());
        }

        return [
            'entry' => ['type' => $entry->type, 'version' => $entry->version, 'label' => $entry->label, 'labelSnippet' => $entry->labelSnippet],
            'bindingId' => $binding->getId(),
            'schema' => json_decode($binding->getFormSchema(), flags: \JSON_THROW_ON_ERROR),
            'values' => $values,
            'revision' => $draft['revision'],
            'title' => $draft['title'],
        ];
    }

    public function saveDraft(string $type, string $version, string $bindingId, string $id, #[\SensitiveParameter] \stdClass $values, int $revision, Context $context): int
    {
        $entry = $this->formEntries->get($type, $version);

        return $this->withSubmissionLock($id, function () use ($type, $entry, $bindingId, $id, $values, $revision, $context): int {
            if ($this->requests->find($type, $id, 1, $context) !== null) {
                throw ApprovalFlowException::formSubmissionConflict($id);
            }
            // The answers were entered against this immutable binding, even if another one is now active.
            $binding = $this->bindings->findById($bindingId, $context);
            if ($binding === null || $binding->getBusinessType() !== $type || $binding->getBusinessVersion() !== $entry->version || $binding->getFormSchemaHash() !== $entry->formSchemaHash) {
                throw ApprovalFlowException::formBindingChanged($type);
            }
            $title = $entry->label ?? (new PublishedForm($entry->formSchema))->title ?? $type;

            try {
                return $this->drafts->save($id, $this->requests->initiatorId($context), $type, $bindingId, $title, $values, $revision);
            } catch (\JsonException $exception) {
                throw ApprovalFlowException::invalidRequestForm('/values', 'Form values must be representable as JSON.', $exception);
            }
        });
    }

    public function collectWithdrawal(ApprovalRequestWithdrawalEvent $event): void
    {
        $type = $event->binding->getBusinessType();
        $version = $event->binding->getBusinessVersion();
        if ($event->getContext()->isAllowed('approval_flow:submit') && $this->formEntries->find($type, $version) !== null) {
            $path = \sprintf('approval-flow/forms/%s/%s/submissions/%s/withdraw', rawurlencode($type), $version, $event->request->getBusinessId());
            $event->allowWithdrawal($path, 'sw-approval-flow.withdraw.confirmation');
        }
    }

    public function withdraw(string $type, string $version, string $submissionId, string $reason, Context $context): void
    {
        $this->formEntries->get($type, $version);
        $request = $this->requests->find($type, $submissionId, 1, $context) ?? throw ApprovalFlowException::requestNotFound($submissionId);
        $binding = $this->bindings->findById($request->getBindingId(), $context);
        if ($binding?->getBusinessVersion() !== $version) {
            throw ApprovalFlowException::formBindingChanged($type);
        }

        $this->requests->withdraw($request->getId(), $reason, $context);
    }

    public function submit(string $type, string $version, string $bindingId, string $submissionId, #[\SensitiveParameter] \stdClass $values, Context $context, int $draftRevision = 0): ApprovalRequestEntity
    {
        $this->formEntries->get($type, $version);

        return $this->withSubmissionLock($submissionId, function () use ($type, $version, $bindingId, $submissionId, $values, $context, $draftRevision): ApprovalRequestEntity {
            $request = $this->requests->find($type, $submissionId, 1, $context);
            if ($request !== null && $request->getBindingId() !== $bindingId) {
                throw ApprovalFlowException::formSubmissionConflict($submissionId);
            }

            $binding = $request === null ? $this->bindings->activeForSubmission($type) : $this->bindings->findById($bindingId, $context);
            if ($binding === null || $binding->getId() !== $bindingId || $binding->getBusinessVersion() !== $version) {
                throw ApprovalFlowException::formBindingChanged($type);
            }

            try {
                $formJson = CanonicalJson::encode(FormAnswers::prepare($values, $binding->getFormSchema()));
            } catch (\JsonException $exception) {
                throw ApprovalFlowException::invalidRequestForm('/values', 'Form values must be representable as JSON.', $exception);
            }
            $revision = Hasher::hash($version . ':' . $formJson, 'sha256');
            if ($request !== null) {
                if ($request->getBusinessRevision() !== $revision) {
                    throw ApprovalFlowException::formSubmissionConflict($submissionId);
                }

                return $request;
            }

            $this->drafts->consume($submissionId, $this->requests->initiatorId($context), $type, $draftRevision);

            // The submit action authorizes this guarded request write and retains the employee identity.
            $request = $context->scope(Context::SYSTEM_SCOPE, fn (Context $writeContext): ApprovalRequestEntity => $this->requests->create(
                $type,
                $submissionId,
                1,
                $revision,
                $formJson,
                $writeContext,
            ));
            $this->requests->start($request->getId(), $context);

            return $request;
        });
    }

    /**
     * @template T
     *
     * @param \Closure(): T $write
     *
     * @return T
     */
    private function withSubmissionLock(string $id, \Closure $write): mixed
    {
        $lock = $this->locks->createLock('approval-form-' . $id);
        $lock->acquire(true);
        try {
            return $this->store->transactional($write);
        } finally {
            $lock->release();
        }
    }
}
