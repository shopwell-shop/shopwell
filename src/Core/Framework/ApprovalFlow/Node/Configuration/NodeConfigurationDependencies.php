<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Configuration;

use Shopwell\Core\Framework\Log\Package;

#[Package('framework')]
interface NodeConfigurationDependencies extends NodeConfiguration
{
    /**
     * @return list<class-string> Additional services whose artifacts this configuration requires.
     */
    public function serviceClasses(): array;
}
