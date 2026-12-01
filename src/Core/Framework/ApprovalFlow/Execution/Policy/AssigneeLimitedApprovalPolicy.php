<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Policy;

use Shopwell\Core\Framework\Log\Package;

/**
 * Limits the number of distinct primary assignees when an approval group opens.
 */
#[Package('framework')]
interface AssigneeLimitedApprovalPolicy extends ApprovalPolicyHandler
{
    /**
     * @return positive-int
     */
    public function getMaxAssignees(): int;
}
