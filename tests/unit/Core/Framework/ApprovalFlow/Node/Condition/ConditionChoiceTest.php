<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Node\Condition;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionChoice;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(ConditionChoice::class)]
class ConditionChoiceTest extends TestCase
{
    public function testOnlyFiniteSetsOfTitledStringConstantsOfferChoiceRules(): void
    {
        $schema = ['type' => 'string', 'oneOf' => [['const' => 'rail', 'title' => 'Train'], ['const' => 'air', 'title' => 'Flight']]];
        static::assertSame(['rail', 'air'], ConditionChoice::values($schema));
        static::assertSame(['rail', 'air'], ConditionChoice::values(['type' => 'array', 'items' => $schema]));
        $schema['oneOf'][] = ['pattern' => '^car'];
        static::assertSame([], ConditionChoice::values($schema));
    }
}
