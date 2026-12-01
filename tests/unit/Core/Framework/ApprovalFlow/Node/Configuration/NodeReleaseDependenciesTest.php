<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Node\Configuration;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\Node\Configuration\NodeReleaseDependencies;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(NodeReleaseDependencies::class)]
class NodeReleaseDependenciesTest extends TestCase
{
    public function testRepeatedReferencesKeepTheirFirstPositionAndDistinctVersions(): void
    {
        $dependencies = new NodeReleaseDependencies();
        foreach (['2.0.0', '1.0.0', '2.0.0'] as $version) {
            $dependencies->addPolicy('finance:review', $version);
            $dependencies->addAssigneeSource('finance:team@' . $version);
        }
        $firstRelease = str_repeat('b', 32);
        $secondRelease = str_repeat('a', 32);
        foreach ([$firstRelease, $secondRelease, $firstRelease] as $releaseId) {
            $dependencies->addSubflowRelease($releaseId);
        }

        static::assertSame([
            ['type' => 'finance:review', 'version' => '2.0.0'],
            ['type' => 'finance:review', 'version' => '1.0.0'],
        ], $dependencies->getPolicies());
        static::assertSame(['finance:team@2.0.0', 'finance:team@1.0.0'], $dependencies->getAssigneeSourceIds());
        static::assertSame([$firstRelease, $secondRelease], $dependencies->getSubflowReleaseIds());
    }
}
