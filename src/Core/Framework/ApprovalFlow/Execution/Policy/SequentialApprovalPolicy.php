<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Policy;

use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
class SequentialApprovalPolicy extends AllApprovalPolicy implements BatchedApprovalPolicy
{
    public function getType(): string
    {
        return 'core:sequential';
    }

    public function getBatchSize(): int
    {
        return 1;
    }
}
