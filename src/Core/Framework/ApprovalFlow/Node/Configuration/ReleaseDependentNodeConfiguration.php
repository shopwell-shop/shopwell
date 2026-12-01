<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Configuration;

use Shopwell\Core\Framework\Log\Package;

/**
 * Declare the release dependencies determined by this compiled configuration.
 */
#[Package('framework')]
interface ReleaseDependentNodeConfiguration extends NodeConfiguration
{
    public function collectDependencies(NodeReleaseDependencies $dependencies): void;
}
