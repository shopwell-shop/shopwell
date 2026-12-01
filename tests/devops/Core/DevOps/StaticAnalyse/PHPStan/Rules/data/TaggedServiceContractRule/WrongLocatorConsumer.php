<?php declare(strict_types=1);

namespace Shopwell\Tests\DevOps\Core\DevOps\StaticAnalyse\PHPStan\Rules\data\TaggedServiceContractRule;

use Symfony\Contracts\Service\ServiceProviderInterface;

class WrongLocatorConsumer
{
    /**
     * @param ServiceProviderInterface<WrongContract> $services
     */
    public function __construct(ServiceProviderInterface $services)
    {
    }
}
