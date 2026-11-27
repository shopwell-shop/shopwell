<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Node\Condition;

use PHPUnit\Framework\Attributes\CoversClass;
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
        $subscriber = new ConditionBindingSubscriber();
        $graph = json_encode(['nodes' => [[
            'type' => ConditionNodeConfiguration::TYPE,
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
