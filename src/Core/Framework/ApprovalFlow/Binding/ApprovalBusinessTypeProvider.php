<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Binding;

use Shopwell\Core\Framework\Log\Package;

/**
 * Supplies persisted declarations that can change while a worker is running.
 */
#[Package('framework')]
interface ApprovalBusinessTypeProvider extends ApprovalBusinessTypeLoader
{
    public function findType(string $type, string $version): ?ApprovalBusinessTypeSpecification;
}
