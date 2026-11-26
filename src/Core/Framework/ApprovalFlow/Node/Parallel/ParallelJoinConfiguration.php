<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Parallel;

use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\NodeConfiguration;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 *
 * @codeCoverageIgnore
 */
#[Package('framework')]
final class ParallelJoinConfiguration implements NodeConfiguration
{
    public const TYPE = 'core:parallel-join';

    public const VERSION = '1.0.0';

    public function jsonSerialize(): \stdClass
    {
        return new \stdClass();
    }
}
