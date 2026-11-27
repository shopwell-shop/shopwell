<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Form;

use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBusinessTypeLoader;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBusinessTypeSpecification;
use Shopwell\Core\Framework\Form\PublishedFormRegistry;
use Shopwell\Core\Framework\Log\Package;

/**
 * Binds an employee submission entry to an independently published form.
 *
 * @final
 */
#[Package('framework')]
class ApprovalFormEntryLoader implements ApprovalBusinessTypeLoader
{
    public function __construct(
        private readonly PublishedFormRegistry $forms,
        private readonly string $formId,
        private readonly string $type,
        private readonly string $version,
        private readonly string $labelSnippet,
    ) {
    }

    public function load(): array
    {
        $form = $this->forms->get($this->formId);

        return [new ApprovalBusinessTypeSpecification($this->type, $this->version, $this->labelSnippet, $form->id, $form->schema)];
    }
}
