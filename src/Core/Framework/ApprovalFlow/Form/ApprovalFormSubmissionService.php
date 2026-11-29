<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Form;

use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingEntity;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingStore;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBusinessTypeRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestEntity;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestService;
use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestStore;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Form\FormAnswers;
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

    public function submit(string $type, string $version, string $bindingId, string $submissionId, #[\SensitiveParameter] \stdClass $values, Context $context): ApprovalRequestEntity
    {
        $this->formEntries->get($type, $version);
        // A new submission has no request row to lock yet.
        $lock = $this->locks->createLock('approval-form-' . $type . '-' . $submissionId);
        $lock->acquire(true);
        try {
            return $this->store->transactional(function () use ($type, $version, $bindingId, $submissionId, $values, $context): ApprovalRequestEntity {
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
        } finally {
            $lock->release();
        }
    }
}
