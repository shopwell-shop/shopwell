<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Request;

use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
enum ApprovalReminderResult: string
{
    case Sent = 'sent';
    case RecentlyReminded = 'recent';
    case NoPendingApprovers = 'noPending';
}
