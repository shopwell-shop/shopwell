<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Event;

use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Event\ShopwellEvent;
use Shopwell\Core\Framework\Log\Package;

/**
 * Dispatched after applying a node entry, within the instance command transaction.
 */
#[Package('framework')]
final readonly class ApprovalNodeEnteredEvent implements ShopwellEvent
{
    /**
     * @internal
     */
    public function __construct(
        public string $instanceId,
        public string $executionId,
        public string $releaseId,
        public string $nodeId,
        public string $type,
        public string $version,
        public string $configurationJson,
        private Context $context,
    ) {
    }

    public function getContext(): Context
    {
        return $this->context;
    }
}
