<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Form;

use Shopwell\Core\Framework\ApprovalFlow\Request\ApprovalRequestEntity;
use Shopwell\Core\Framework\ApprovalFlow\Result\ApprovalResult;
use Shopwell\Core\Framework\ApprovalFlow\Result\ApprovalResultHandler;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Log\Package;
use Symfony\Contracts\EventDispatcher\EventDispatcherInterface;

/**
 * @final
 */
#[Package('framework')]
class ApprovalFormResultHandler implements ApprovalResultHandler
{
    public function __construct(
        private readonly string $type,
        private readonly string $version,
        private readonly EventDispatcherInterface $events,
    ) {
    }

    public function getType(): string
    {
        return $this->type;
    }

    public function getVersion(): string
    {
        return $this->version;
    }

    public function handle(ApprovalResult $result, ApprovalRequestEntity $request, Context $context): void
    {
        $this->events->dispatch(new ApprovalFormCompletedEvent($this->type, $request->getId(), $result, $context));
    }
}
