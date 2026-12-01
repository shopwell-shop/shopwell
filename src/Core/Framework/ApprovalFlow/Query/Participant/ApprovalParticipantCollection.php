<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Query\Participant;

use Shopwell\Core\Framework\DataAbstractionLayer\EntityCollection;
use Shopwell\Core\Framework\Log\Package;

/**
 * @extends EntityCollection<ApprovalParticipantEntity>
 *
 * @codeCoverageIgnore
 */
#[Package('framework')]
class ApprovalParticipantCollection extends EntityCollection
{
    public function getApiAlias(): string
    {
        return 'approval_flow_participant_collection';
    }

    protected function getExpectedClass(): string
    {
        return ApprovalParticipantEntity::class;
    }
}
