<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Policy;

use Shopwell\Core\Framework\Log\Package;

/**
 * Activates the frozen reviewers in ordered batches. Unassigned reviewers count as pending votes.
 */
#[Package('framework')]
interface BatchedApprovalPolicy extends ApprovalPolicyHandler
{
    /**
     * @return positive-int Number of reviewers activated together.
     */
    public function getBatchSize(): int;
}
