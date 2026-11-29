<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Node\Condition;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionOperatorRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionPresence;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(ConditionOperatorRegistry::class)]
class ConditionOperatorRegistryTest extends TestCase
{
    public function testTwoServicesCannotClaimTheSameOperator(): void
    {
        $this->expectExceptionObject(ApprovalFlowException::invalidNodeType(ConditionPresence::class, 'Duplicate condition operator: filled'));
        new ConditionOperatorRegistry([new ConditionPresence(), new ConditionPresence()]);
    }
}
