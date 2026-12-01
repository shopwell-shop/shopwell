<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Query\Participant;

use Shopwell\Core\Framework\ApprovalFlow\Execution\Node\ApprovalNodeExecutionEntity;
use Shopwell\Core\Framework\DataAbstractionLayer\Entity;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityIdTrait;
use Shopwell\Core\Framework\Log\Package;

/**
 * @codeCoverageIgnore
 */
#[Package('framework')]
class ApprovalParticipantEntity extends Entity
{
    use EntityIdTrait;

    protected string $executionId;

    protected string $recipientId;

    protected string $view;

    protected ?ApprovalNodeExecutionEntity $execution = null;

    public function getView(): string
    {
        return $this->view;
    }

    public function getExecution(): ?ApprovalNodeExecutionEntity
    {
        return $this->execution;
    }

    public function getExecutionId(): string
    {
        return $this->executionId;
    }

    public function setExecutionId(string $executionId): void
    {
        $this->executionId = $executionId;
    }

    public function getRecipientId(): string
    {
        return $this->recipientId;
    }

    public function setRecipientId(string $recipientId): void
    {
        $this->recipientId = $recipientId;
    }
}
