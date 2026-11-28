<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Result;

use Shopwell\Core\Framework\Log\Package;

#[Package('framework')]
interface ApprovalResultHandlerProvider
{
    public function findHandler(string $type, string $version): ?ApprovalResultHandler;
}
