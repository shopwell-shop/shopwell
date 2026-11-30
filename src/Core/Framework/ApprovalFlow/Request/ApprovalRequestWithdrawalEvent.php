<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Request;

use Shopwell\Core\Framework\ApprovalFlow\Binding\ApprovalBindingEntity;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\Event\ShopwellEvent;
use Shopwell\Core\Framework\Log\Package;

/**
 * The business owner supplies its Admin API action for the initiator of a running request.
 * The action accepts a POST with a reason and enforces the owner's withdrawal rules.
 *
 * @final
 */
#[Package('framework')]
class ApprovalRequestWithdrawalEvent implements ShopwellEvent
{
    /**
     * @var array{path: string, confirmationSnippet: string}|null
     */
    private ?array $action = null;

    public function __construct(
        public readonly ApprovalRequestEntity $request,
        public readonly ApprovalBindingEntity $binding,
        private readonly Context $context,
    ) {
    }

    public function getContext(): Context
    {
        return $this->context;
    }

    public function allowWithdrawal(string $path, string $confirmationSnippet): void
    {
        $this->action = ['path' => $path, 'confirmationSnippet' => $confirmationSnippet];
    }

    /**
     * @return array{path: string, confirmationSnippet: string}|null
     */
    public function getAction(): ?array
    {
        return $this->action;
    }
}
