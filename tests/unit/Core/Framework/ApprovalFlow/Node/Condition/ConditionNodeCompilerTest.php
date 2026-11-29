<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Node\Condition;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Execution\NodeExecutionContext;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphJsonDecoder;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphSchemaValidator;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Loader\NodeTypeSourceDirectory;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Loader\YamlNodeTypeLoader;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Registry\NodeTypeRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionDate;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionMatcher;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionNodeCompiler;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionNodeConfiguration;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionOperator;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionOperatorRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionRuleValidator;
use Shopwell\Core\Framework\Log\Package;
use Symfony\Component\Filesystem\Filesystem;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(ConditionNodeCompiler::class)]
class ConditionNodeCompilerTest extends TestCase
{
    public function testAnExtraOperatorRunsWithoutChangingAnExistingPlansDependencies(): void
    {
        $weekday = static::createStub(ConditionOperator::class);
        $weekday->method('operands')->willReturn(['calendar:weekday' => false]);
        $weekday->method('evaluate')->willReturn(true);
        $dates = new ConditionDate();
        $base = new ConditionOperatorRegistry([$dates]);
        $extended = new ConditionOperatorRegistry([$dates, $weekday]);
        $date = '{"field":"day","operator":"before","value":"2028-03-01"}';
        $original = $this->compile($base, $date);
        $rebuilt = $this->compile($extended, $date);
        static::assertSame(json_encode($original), json_encode($rebuilt));
        static::assertSame([ConditionDate::class], $rebuilt->serviceClasses());

        $custom = $this->compile($extended, '{"field":"day","operator":"calendar:weekday"}');
        static::assertSame([$weekday::class], $custom->serviceClasses());
        $matcher = new ConditionMatcher(new NodeExecutionContext('{"day":"2028-02-29"}'), $extended);
        static::assertTrue($matcher->matchesAll($custom->branches[0]->groups[0]));
    }

    #[DataProvider('invalidRules')]
    public function testRejectsInvalidPublishedOperands(string $rule, string $path): void
    {
        try {
            $this->compile(ConditionOperatorFixture::registry(), $rule);
            static::fail('The comparison must not compile.');
        } catch (ApprovalFlowException $exception) {
            static::assertSame('/branches/0/groups/0/0' . $path, $exception->getParameters()['path']);
        }
    }

    public static function invalidRules(): iterable
    {
        yield 'sum comparison without a threshold' => ['{"field":"lines","operator":"columnSum","value":{"column":"amount","comparison":">"}}', '/value'];
        yield 'sum with a text threshold' => ['{"field":"lines","operator":"columnSum","value":{"column":"amount","comparison":">","threshold":"100"}}', '/value/threshold'];
        yield 'multiple choice needs a comparison set' => ['{"field":"category","operator":"containsAll","value":[]}', '/value'];
        yield 'duplicate choice IDs' => ['{"field":"category","operator":"containsAny","value":["a","a"]}', '/value'];
        yield 'scalar on set comparison' => ['{"field":"category","operator":"containsAll","value":"a"}', '/value'];
        yield 'unknown operator' => ['{"field":"day","operator":"unknown"}', '/operator'];
        yield 'date without a comparison value' => ['{"field":"day","operator":"before"}', '/value'];
        yield 'invalid calendar day' => ['{"field":"day","operator":"on","value":"2027-02-29"}', '/value'];
        yield 'unexpected operand on unary test' => ['{"field":"day","operator":"notFilled","value":false}', ''];
    }

    private function compile(ConditionOperatorRegistry $operators, string $rule): ConditionNodeConfiguration
    {
        $loader = new YamlNodeTypeLoader(new Filesystem(), [new NodeTypeSourceDirectory('core', \dirname(__DIR__, 7) . '/src/Core/Framework/ApprovalFlow/Resources/node-types')]);
        $schemas = new GraphSchemaValidator();
        $compiler = new ConditionNodeCompiler(new NodeTypeRegistry([$loader]), new GraphJsonDecoder(), $schemas, $operators, new ConditionRuleValidator($operators, $schemas));

        return $compiler->compile(ConditionNodeConfiguration::TYPE, ConditionNodeConfiguration::VERSION, '{"branches":[{"id":"day","label":"Day","groups":[[' . $rule . ']]}]}');
    }
}
