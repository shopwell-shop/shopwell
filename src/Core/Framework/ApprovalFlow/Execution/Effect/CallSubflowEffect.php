<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Effect;

use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\NodeEffectType;
use Shopwell\Core\Framework\Log\Package;

/**
 * Call the published release frozen in the node configuration and wait for it to return.
 *
 * @codeCoverageIgnore
 */
#[Package('framework')]
final readonly class CallSubflowEffect implements NodeEffect
{
    public function __construct(public string $releaseId)
    {
    }

    public function getType(): NodeEffectType
    {
        return NodeEffectType::CallSubflow;
    }
}
