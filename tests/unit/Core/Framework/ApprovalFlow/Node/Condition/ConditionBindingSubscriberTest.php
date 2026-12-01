<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Node\Condition;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\ApprovalFlowException;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingValidationEvent;
use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBusinessTypeSpecification;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionBindingSubscriber;
use Shopwell\Core\Framework\ApprovalFlow\Node\Condition\ConditionNodeConfiguration;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(ConditionBindingSubscriber::class)]
class ConditionBindingSubscriberTest extends TestCase
{
    public function testTheBoundBusinessVersionOwnsTheComparisonOperators(): void
    {
        $subscriber = new ConditionBindingSubscriber(ConditionOperatorFixture::registry());
        $graph = json_encode(['nodes' => [[
            'type' => ConditionNodeConfiguration::TYPE,
            'typeVersion' => ConditionNodeConfiguration::VERSION,
            'config' => ['branches' => [[
                'id' => 'bulk',
                'label' => 'Bulk',
                'groups' => [[['field' => 'quantity', 'operator' => '>=', 'value' => 10]]],
            ]]],
        ]]], \JSON_THROW_ON_ERROR);
        $context = Context::createDefaultContext();
        $subscriber->validate(new ApprovalBindingValidationEvent($this->purchase('2.0.0', ['=', '>=']), $graph, $context));

        $this->expectExceptionObject(ApprovalFlowException::invalidNodeConfiguration(
            ConditionNodeConfiguration::TYPE,
            ConditionNodeConfiguration::VERSION,
            '/nodes/0/config/branches/0/groups/0/0',
            'Unsupported condition for field "quantity" in purchase:order@1.0.0.',
        ));
        $subscriber->validate(new ApprovalBindingValidationEvent($this->purchase('1.0.0', ['=']), $graph, $context));
    }

    public function testOtherNodeVersionsOwnTheirConditionConfiguration(): void
    {
        $graph = '{"nodes":[{"type":"core:condition","typeVersion":"2.0.0","config":{}},{"type":"core:condition","typeVersion":"1.0.0","config":{"branches":[{"groups":[[{"field":"quantity","operator":">=","value":10}]]}]}}]}';

        $this->expectExceptionObject(ApprovalFlowException::invalidNodeConfiguration(
            ConditionNodeConfiguration::TYPE,
            ConditionNodeConfiguration::VERSION,
            '/nodes/1/config/branches/0/groups/0/0',
            'Unsupported condition for field "quantity" in purchase:order@1.0.0.',
        ));
        (new ConditionBindingSubscriber(ConditionOperatorFixture::registry()))->validate(new ApprovalBindingValidationEvent(
            $this->purchase('1.0.0', ['=']),
            $graph,
            Context::createDefaultContext(),
        ));
    }

    public function testAChoiceRuleUsesTheStableValueFromTheBoundFormVersion(): void
    {
        $graph = '{"nodes":[{"type":"core:condition","typeVersion":"1.0.0","config":{"branches":[{"id":"travel","label":"Travel","groups":[[{"field":"mode","operator":"selected","value":"rail"}]]}]}}]}';
        $subscriber = new ConditionBindingSubscriber(ConditionOperatorFixture::registry());
        $context = Context::createDefaultContext();
        foreach (['Train', 'High speed rail'] as $title) {
            $schema = ['type' => 'array', 'items' => ['type' => 'string', 'oneOf' => [['const' => 'rail', 'title' => $title]]]];
            $subscriber->validate(new ApprovalBindingValidationEvent($this->travel($schema), $graph, $context));
        }

        $this->expectExceptionObject(ApprovalFlowException::invalidNodeConfiguration(
            ConditionNodeConfiguration::TYPE,
            ConditionNodeConfiguration::VERSION,
            '/nodes/0/config/branches/0/groups/0/0',
            'Unsupported condition for field "mode" in travel:request@1.0.0.',
        ));
        $subscriber->validate(new ApprovalBindingValidationEvent($this->travel(['type' => 'string', 'oneOf' => [['const' => 'air', 'title' => 'Flight']]]), $graph, $context));
    }

    public function testOnlyDecimalFieldsCanUseAFractionalThreshold(): void
    {
        $graph = '{"nodes":[{"type":"core:condition","typeVersion":"1.0.0","config":{"branches":[{"id":"long","label":"Long","groups":[[{"field":"mode","operator":">=","value":2.5}]]}]}}]}';
        $subscriber = new ConditionBindingSubscriber(ConditionOperatorFixture::registry());
        $context = Context::createDefaultContext();
        $subscriber->validate(new ApprovalBindingValidationEvent($this->travel(['type' => 'number']), $graph, $context));

        $this->expectExceptionObject(ApprovalFlowException::invalidNodeConfiguration(
            ConditionNodeConfiguration::TYPE,
            ConditionNodeConfiguration::VERSION,
            '/nodes/0/config/branches/0/groups/0/0',
            'Unsupported condition for field "mode" in travel:request@1.0.0.',
        ));
        $subscriber->validate(new ApprovalBindingValidationEvent($this->travel(['type' => 'integer']), $graph, $context));
    }

    /**
     * @param array<string, mixed> $property
     */
    #[DataProvider('incompatibleRules')]
    public function testRejectsIncompatibleRules(array $property, string|bool $value, string $operator): void
    {
        $rule = ['field' => 'mode', 'operator' => $operator, 'value' => $value];
        $graph = ['nodes' => [['type' => ConditionNodeConfiguration::TYPE, 'typeVersion' => ConditionNodeConfiguration::VERSION, 'config' => ['branches' => [
            ['id' => 'early', 'label' => 'Early', 'groups' => [[$rule]]],
        ]]]]];
        $this->expectException(ApprovalFlowException::class);
        (new ConditionBindingSubscriber(ConditionOperatorFixture::registry()))->validate(new ApprovalBindingValidationEvent(
            $this->travel($property),
            json_encode($graph, \JSON_THROW_ON_ERROR),
            Context::createDefaultContext(),
        ));
    }

    public static function incompatibleRules(): iterable
    {
        yield 'boolean cannot use an ordered comparison' => [['type' => 'boolean'], false, '>'];
        yield 'boolean threshold is not text' => [['type' => 'boolean'], 'false', '='];
        yield 'boolean threshold is not a number' => [['type' => 'number'], true, '='];
        yield 'disabled boolean comparison' => [['type' => 'boolean', 'x-shopwell-condition' => ['operators' => []]], true, '='];
        yield 'plain text field' => [['type' => 'string'], '2028-02-29', 'before'];
        yield 'date and time field' => [['type' => 'string', 'format' => 'date-time'], '2028-02-29', 'before'];
        yield 'impossible calendar date' => [['type' => 'string', 'format' => 'date'], '2027-02-29', 'before'];
        yield 'explicit operators exclude before' => [['type' => 'string', 'format' => 'date', 'x-shopwell-condition' => ['operators' => ['on']]], '2028-02-29', 'before'];
    }

    /**
     * @param array<string, mixed> $property
     */
    private function travel(array $property): ApprovalBusinessTypeSpecification
    {
        $schema = ['$id' => 'travel:form', 'type' => 'object', 'properties' => ['mode' => $property]];

        return new ApprovalBusinessTypeSpecification('travel:request', '1.0.0', 'travel', 'test', json_encode($schema, \JSON_THROW_ON_ERROR));
    }

    /**
     * @param list<string> $operators
     */
    private function purchase(string $version, array $operators): ApprovalBusinessTypeSpecification
    {
        $schema = [
            '$id' => 'purchase:order',
            'type' => 'object',
            'properties' => ['quantity' => ['type' => 'integer', 'x-shopwell-condition' => ['operators' => $operators]]],
        ];

        return new ApprovalBusinessTypeSpecification('purchase:order', $version, 'purchase.order', 'plugin:purchase', json_encode($schema, \JSON_THROW_ON_ERROR));
    }
}
