<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Query\Participant;

use Shopwell\Core\Framework\ApprovalFlow\Execution\Event\ApprovalNodeEnteredEvent;
use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceWriteGuard;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityRepository;
use Shopwell\Core\Framework\Log\Package;

#[Package('framework')]
final class ApprovalParticipantAccess
{
    /**
     * @internal
     *
     * @param EntityRepository<ApprovalParticipantCollection> $participants
     */
    public function __construct(
        private readonly EntityRepository $participants,
        private readonly ApprovalInstanceWriteGuard $writeGuard,
    ) {
    }

    /**
     * Make this execution's published field rules visible to the recipients of a registered inbox.
     *
     * @param non-empty-list<string> $recipientIds
     */
    public function grant(ApprovalNodeEnteredEvent $event, string $view, array $recipientIds): void
    {
        $participants = [];
        foreach ($recipientIds as $recipientId) {
            $participants[] = ['view' => $view, 'executionId' => $event->executionId, 'recipientId' => $recipientId];
        }
        $this->writeGuard->write($event->getContext(), function (Context $context) use ($participants): void {
            $this->participants->create($participants, $context);
        });
    }
}
