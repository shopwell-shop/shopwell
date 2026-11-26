<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Node\Configuration;

use Shopwell\Core\Defaults;
use Shopwell\Core\Framework\Log\Package;

#[Package('framework')]
final readonly class ApprovalTimeout implements \JsonSerializable
{
    public function __construct(
        public int $minutes,
        public string $policy,
    ) {
    }

    public function dueAt(\DateTimeImmutable $start): string
    {
        return $start->setTimezone(new \DateTimeZone('UTC'))
            ->add(new \DateInterval('PT' . $this->minutes . 'M'))
            ->format(Defaults::STORAGE_DATE_TIME_FORMAT);
    }

    /**
     * @return array{minutes: int, policy: string}
     */
    public function jsonSerialize(): array
    {
        return ['minutes' => $this->minutes, 'policy' => $this->policy];
    }
}
