<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Release;

use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingStore;
use Shopwell\Core\Framework\DataAbstractionLayer\Event\EntityLoadedEvent;
use Shopwell\Core\Framework\DataAbstractionLayer\PartialEntity;
use Shopwell\Core\Framework\Log\Package;
use Symfony\Component\EventDispatcher\EventSubscriberInterface;

/**
 * @internal
 */
#[Package('framework')]
class ApprovalReleaseLoadedSubscriber implements EventSubscriberInterface
{
    public function __construct(private readonly ApprovalBindingStore $bindings)
    {
    }

    public static function getSubscribedEvents(): array
    {
        return [
            'approval_flow_release.loaded' => 'markActiveReleases',
            'approval_flow_release.partial_loaded' => 'markActiveReleases',
        ];
    }

    /**
     * @param EntityLoadedEvent<ApprovalReleaseEntity|PartialEntity> $event
     */
    public function markActiveReleases(EntityLoadedEvent $event): void
    {
        $activeIds = array_flip($this->bindings->activeReleaseIds($event->getIds()));

        foreach ($event as $release) {
            $release->assign(['active' => isset($activeIds[$release->getUniqueIdentifier()])]);
        }
    }
}
