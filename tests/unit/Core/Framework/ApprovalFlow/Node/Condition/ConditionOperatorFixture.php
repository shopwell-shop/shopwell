<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Node\Condition;

use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionChoice;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionChoiceSet;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionColumnSum;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionDate;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionOperatorRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionPresence;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionScalar;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
final class ConditionOperatorFixture
{
    public static function registry(): ConditionOperatorRegistry
    {
        return new ConditionOperatorRegistry([new ConditionScalar(), new ConditionChoice(), new ConditionChoiceSet(), new ConditionColumnSum(), new ConditionDate(), new ConditionPresence()]);
    }
}
