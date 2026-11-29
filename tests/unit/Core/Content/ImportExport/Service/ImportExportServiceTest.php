<?php

declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Content\ImportExport\Service;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Content\ImportExport\Aggregate\ImportExportFile\ImportExportFileEntity;
use Shopwell\Core\Content\ImportExport\Aggregate\ImportExportLog\ImportExportLogDefinition;
use Shopwell\Core\Content\ImportExport\Aggregate\ImportExportLog\ImportExportLogEntity;
use Shopwell\Core\Content\ImportExport\ImportExportException;
use Shopwell\Core\Content\ImportExport\ImportExportProfileDefinition;
use Shopwell\Core\Content\ImportExport\ImportExportProfileEntity;
use Shopwell\Core\Content\ImportExport\Service\AbstractFileService;
use Shopwell\Core\Content\ImportExport\Service\FileService;
use Shopwell\Core\Content\ImportExport\Service\ImportExportService;
use Shopwell\Core\Content\Product\ProductDefinition;
use Shopwell\Core\Framework\Context;
use Shopwell\Core\Framework\DataAbstractionLayer\EntityCollection;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Uuid\Uuid;
use Shopwell\Core\System\User\UserCollection;
use Shopwell\Core\System\User\UserDefinition;
use Shopwell\Core\Test\Stub\DataAbstractionLayer\StaticEntityRepository;
use Symfony\Component\HttpFoundation\File\UploadedFile;

/**
 * @internal
 */
#[Package('fundamentals@after-sales')]
#[CoversClass(ImportExportService::class)]
class ImportExportServiceTest extends TestCase
{
    public function testPrepareExportWithImportOnlyProfileThrowsException(): void
    {
        $profileId = Uuid::randomHex();

        $this->expectExceptionObject(ImportExportException::profileWrongType($profileId, 'import'));

        $this->createImportExportService($profileId)->prepareExport(
            Context::createDefaultContext(),
            $profileId,
            new \DateTimeImmutable(),
        );
    }

    public function testPrepareExportWithImportOnlyProfileDoesNotThrowExceptionIfInvalidRecordsShouldBeExported(): void
    {
        $profileId = Uuid::randomHex();

        $log = $this->createImportExportService($profileId)->prepareExport(
            Context::createDefaultContext(),
            $profileId,
            new \DateTimeImmutable(),
            activity: ImportExportLogEntity::ACTIVITY_INVALID_RECORDS_EXPORT
        );

        static::assertSame($profileId, $log->getProfileId());
        static::assertSame('test_profile', $log->getProfileName());
    }

    public function testTheEscapeParameterOfTheImportRequestConfigReachesTheLogConfig(): void
    {
        $profileId = Uuid::randomHex();

        $fileEntity = new ImportExportFileEntity();
        $fileEntity->setId(Uuid::randomHex());

        $fileService = static::createStub(FileService::class);
        $fileService->method('detectType')->willReturn('text/csv');
        $fileService->method('storeFile')->willReturn($fileEntity);

        $log = $this->createImportExportService($profileId, $fileService)->prepareImport(
            Context::createDefaultContext(),
            $profileId,
            new \DateTimeImmutable(),
            new UploadedFile(__FILE__, 'export.csv', 'text/csv', null, true),
            ['parameters' => ['escape' => '\\']],
        );

        $parameters = $log->getConfig()['parameters'] ?? null;
        static::assertIsArray($parameters);
        static::assertSame('\\', $parameters['escape'] ?? null);
    }

    private function createImportExportService(string $profileId, ?AbstractFileService $fileService = null): ImportExportService
    {
        $profile = new ImportExportProfileEntity();
        $profile->setId($profileId);
        $profile->setUniqueIdentifier($profileId);
        $profile->setType(ImportExportProfileEntity::TYPE_IMPORT);
        $profile->setTechnicalName('test_profile');
        $profile->setConfig([]);
        $profile->setSourceEntity(ProductDefinition::ENTITY_NAME);
        $profile->setFileType('text/csv');

        $logRepo = new StaticEntityRepository([], new ImportExportLogDefinition());

        $userRepo = StaticEntityRepository::of(UserCollection::class, [], new UserDefinition());

        $profileRepo = new StaticEntityRepository([new EntityCollection([$profile])], new ImportExportProfileDefinition());

        return new ImportExportService(
            $logRepo,
            $userRepo,
            $profileRepo,
            $fileService ?? static::createStub(FileService::class),
        );
    }
}
