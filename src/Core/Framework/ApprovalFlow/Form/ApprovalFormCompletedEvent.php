<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Form;

use Shopwell\Core\Framework\ApprovalFlow\Result\ApprovalResult;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Event\ShopwellEvent;
use Shopwell\Core\Framework\Log\Package;

/**
 * Listeners receive at-least-once delivery and can deduplicate by result ID.
 *
 * @final
 *
 * @codeCoverageIgnore
 */
#[Package('framework')]
class ApprovalFormCompletedEvent implements ShopwellEvent
{
    public function __construct(
        public readonly string $type,
        public readonly string $requestId,
        public readonly ApprovalResult $result,
        private readonly Context $context,
    ) {
    }

    public function getContext(): Context
    {
        return $this->context;
    }
}
