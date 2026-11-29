<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Node\Condition;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\Diagnostics\ViolationCategory;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphSchemaValidator;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionRuleValidator;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(ConditionRuleValidator::class)]
class ConditionRuleValidatorTest extends TestCase
{
    public function testAnUnfinishedRowCanBeSavedAndAnUnknownOperatorIsReportedAtItsField(): void
    {
        $validator = new ConditionRuleValidator(ConditionOperatorFixture::registry(), new GraphSchemaValidator());
        $path = '/branches/0/groups/0/0';
        static::assertSame([], $validator->violations((object) ['field' => 'day'], $path));

        $missing = $validator->violations((object) ['operator' => 'before'], $path);
        static::assertSame(ViolationCategory::Draft, $missing[0]->category);
        static::assertSame($path . '/value', $missing[0]->path);
        $unknown = $validator->violations((object) ['operator' => 'calendar:removed'], $path);
        static::assertSame(ViolationCategory::Capability, $unknown[0]->category);
        static::assertSame($path . '/operator', $unknown[0]->path);
    }
}
