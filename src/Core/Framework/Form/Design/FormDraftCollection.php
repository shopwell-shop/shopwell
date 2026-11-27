<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\Form\Design;

use Shopwell\Core\Framework\DataAbstractionLayer\EntityCollection;
use Shopwell\Core\Framework\Log\Package;

/**
 * @extends EntityCollection<FormDraftEntity>
 *
 * @codeCoverageIgnore
 */
#[Package('framework')]
class FormDraftCollection extends EntityCollection
{
    public function getApiAlias(): string
    {
        return 'form_draft_collection';
    }

    protected function getExpectedClass(): string
    {
        return FormDraftEntity::class;
    }
}
