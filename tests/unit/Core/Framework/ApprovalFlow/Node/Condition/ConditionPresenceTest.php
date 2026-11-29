<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Node\Condition;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionPresence;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(ConditionPresence::class)]
class ConditionPresenceTest extends TestCase
{
    /**
     * @param array<string, mixed> $values
     */
    #[DataProvider('answers')]
    public function testPresenceUsesTheSubmittedAnswer(array $values, bool $filled): void
    {
        $operator = new ConditionPresence();
        static::assertSame($filled, $operator->evaluate((object) ['field' => 'answer', 'operator' => 'filled'], $values, !isset($values['answer'])));
        static::assertSame(!$filled, $operator->evaluate((object) ['field' => 'answer', 'operator' => 'notFilled'], $values, !isset($values['answer'])));
    }

    public static function answers(): iterable
    {
        yield 'optional answer omitted' => [[], false];
        yield 'empty text' => [['answer' => ''], false];
        yield 'no selections' => [['answer' => []], false];
        yield 'explicit no' => [['answer' => false], true];
        yield 'zero amount' => [['answer' => 0], true];
        yield 'one selection' => [['answer' => ['rail']], true];
    }
}
