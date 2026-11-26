<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Execution\Scope;

use Shopwell\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalInstanceDefinition;
use Shopwell\Core\Framework\ApprovalFlow\Release\ApprovalReleaseDefinition;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityDefinition;
use Shopwell\Core\Framework\DataAbstractionLayer\Field\EnumField;
use Shopwell\Core\Framework\DataAbstractionLayer\Field\FkField;
use Shopwell\Core\Framework\DataAbstractionLayer\Field\Flag\AllowHtml;
use Shopwell\Core\Framework\DataAbstractionLayer\Field\Flag\PrimaryKey;
use Shopwell\Core\Framework\DataAbstractionLayer\Field\Flag\Required;
use Shopwell\Core\Framework\DataAbstractionLayer\Field\IdField;
use Shopwell\Core\Framework\DataAbstractionLayer\Field\IntField;
use Shopwell\Core\Framework\DataAbstractionLayer\Field\LongTextField;
use Shopwell\Core\Framework\DataAbstractionLayer\Field\ManyToOneAssociationField;
use Shopwell\Core\Framework\DataAbstractionLayer\FieldCollection;
use Shopwell\Core\Framework\Log\Package;

/**
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\Framework\ApprovalFlow\Execution\Instance\ApprovalParallelExecutionTest
 */
#[Package('framework')]
class ApprovalExecutionScopeDefinition extends EntityDefinition
{
    final public const ENTITY_NAME = 'approval_flow_execution_scope';

    public function getEntityName(): string
    {
        return self::ENTITY_NAME;
    }

    public function getEntityClass(): string
    {
        return ApprovalExecutionScopeEntity::class;
    }

    public function getCollectionClass(): string
    {
        return ApprovalExecutionScopeCollection::class;
    }

    protected function defineFields(): FieldCollection
    {
        return new FieldCollection([
            (new IdField('id', 'id'))->addFlags(new PrimaryKey(), new Required()),
            (new FkField('instance_id', 'instanceId', ApprovalInstanceDefinition::class))->addFlags(new Required()),
            new FkField('parent_id', 'parentId', self::class),
            new FkField('subflow_release_id', 'subflowReleaseId', ApprovalReleaseDefinition::class),
            (new IntField('generation', 'generation', 1))->addFlags(new Required()),
            (new LongTextField('join_node_id', 'joinNodeId'))->addFlags(new Required(), new AllowHtml(sanitized: false)),
            (new EnumField('status', 'status', ApprovalExecutionScopeStatus::Open))->addFlags(new Required()),
            new ManyToOneAssociationField('instance', 'instance_id', ApprovalInstanceDefinition::class, 'id', false),
            new ManyToOneAssociationField('parent', 'parent_id', self::class, 'id', false),
            new ManyToOneAssociationField('subflowRelease', 'subflow_release_id', ApprovalReleaseDefinition::class, 'id', false),
        ]);
    }
}
