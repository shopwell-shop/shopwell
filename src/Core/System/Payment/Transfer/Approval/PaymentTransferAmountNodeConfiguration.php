<?php declare(strict_types=1);

namespace Shopwell\Core\System\Payment\Transfer\Approval;

use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\NodeConfiguration;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 *
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\System\Payment\Transfer\PaymentTransferAmountRoutingTest
 */
#[Package('framework')]
final readonly class PaymentTransferAmountNodeConfiguration implements NodeConfiguration
{
    public const TYPE = 'payment:transfer-amount';

    public const VERSION = '1.0.0';

    public const BELOW = 'below';

    public const AT_OR_ABOVE = 'atOrAbove';

    public function __construct(
        public string $currency,
        public int $threshold,
    ) {
    }

    /**
     * @return array{currency: string, threshold: int}
     */
    public function jsonSerialize(): array
    {
        return ['currency' => $this->currency, 'threshold' => $this->threshold];
    }
}
