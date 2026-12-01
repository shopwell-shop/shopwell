<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Query\Participant;

use Shopwell\Core\Framework\ApprovalFlow\Execution\Node\ApprovalNodeExecutionDefinition;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityDefinition;
use Shopwell\Core\Framework\DataAbstractionLayer\Field\FkField;
use Shopwell\Core\Framework\DataAbstractionLayer\Field\Flag\PrimaryKey;
use Shopwell\Core\Framework\DataAbstractionLayer\Field\Flag\Required;
use Shopwell\Core\Framework\DataAbstractionLayer\Field\IdField;
use Shopwell\Core\Framework\DataAbstractionLayer\Field\ManyToOneAssociationField;
use Shopwell\Core\Framework\DataAbstractionLayer\Field\StringField;
use Shopwell\Core\Framework\DataAbstractionLayer\FieldCollection;
use Shopwell\Core\Framework\Log\Package;

/**
 * @codeCoverageIgnore
 *
 * @see \Shopwell\Tests\Integration\Core\System\Payment\Transfer\PaymentTransferApprovalExecutionTest
 */
#[Package('framework')]
class ApprovalParticipantDefinition extends EntityDefinition
{
    final public const ENTITY_NAME = 'approval_flow_participant';

    public function getEntityName(): string
    {
        return self::ENTITY_NAME;
    }

    public function getEntityClass(): string
    {
        return ApprovalParticipantEntity::class;
    }

    public function getCollectionClass(): string
    {
        return ApprovalParticipantCollection::class;
    }

    protected function defineFields(): FieldCollection
    {
        return new FieldCollection([
            (new IdField('id', 'id'))->addFlags(new PrimaryKey(), new Required()),
            (new FkField('execution_id', 'executionId', ApprovalNodeExecutionDefinition::class))->addFlags(new Required()),
            (new StringField('view', 'view', 64))->addFlags(new Required()),
            (new IdField('recipient_id', 'recipientId'))->addFlags(new Required()),
            new ManyToOneAssociationField('execution', 'execution_id', ApprovalNodeExecutionDefinition::class, 'id', false),
        ]);
    }
}
